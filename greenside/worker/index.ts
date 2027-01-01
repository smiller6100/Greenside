/// <reference types="@cloudflare/workers-types" />
import { SHOT_LIMIT } from "./shots"; // P16-B1
import { courseWeather, type WxDeps } from "./weather"; // P13 I
import { resolveTeeCard } from "../src/lib/teeCat"; // P13 corrected card of a played round
import { handleCourseData, handleCourseAccessAdmin } from "./courseAccess";
import { SANDBOX_ORG_ID, SANDBOX_NAME, SANDBOX_ORIGIN } from "./sandboxCourse";
import { sandboxEligibleId, sbxScopedNs } from "./sandboxAccess"; // P12R3
import { testHold, withLastRole } from "./lastRole";
import { handleIssues, handleIssuesAdmin } from "./issues"; // P16
import { handleGap4, handleGap4Admin, acctLog, type Gap4Deps } from "./gap4Routes"; // GAP STREAM 4
import { SIGNIN_AUDIT_KEY } from "./platformReq"; // GAP STREAM 4
import { simRounds, normSim } from "./sandboxSim"; // P13 (workstream D)
import { handleLeagueStart } from "./leagueStart"; // LGDASH9
import { courseAliasKey } from "../src/lib/courseAlias"; // P11
import { validLatLng } from "./geoValid"; // P10-F
import { courseToHoles, gcToHoles, courseName, poolListings } from "./providerCards"; // P11-A/B
import { applyTeeCards } from "./teeCards"; // tee categories
import { courseGate, sandboxGate, namesSandbox } from "./compGate"; // P11-4 (review 3): one fail-closed gate
import { handleFriends, endFriendship, lookUp } from "./friendRoutes"; // Workstream G
import { handleInvites } from "./invites"; // P13-H
import { handlePlays, reserveStart, commitStart } from "./plays"; // P13-K
import { handleGolfFeed, noteEvent } from "./golfFeed"; // P14-C/D
import { dirSync } from "./golferDir"; // P14-A
import { readOutlook, outlookRange } from "./outlook"; // P13-K
import { friendIdOk } from "./friends";
import { GolfRound } from "./GolfRound";
import { CourseCatalog } from "./CourseCatalog";
import { UserProfile } from "./UserProfile";
import { League } from "./League";
import { CupEvent } from "./CupEvent";
import { AccountCred } from "./AccountCred";
import { RateLimit, rateLimited, rateOver } from "./ratelimit";
import { addExtras, addPairs, buildCard, buildNines, extrasPrompt, extrasSchema, pairsPrompt, pairsSchema, placeRow, reconcileSI, siReadings } from "./scanCard";
import { OSM_ID, hmStitch, lostOuter, osmCard, osmHit, osmQueries, osmWhy, otherCourses, outlineBox, type OsmHit } from "./osmCourse";
import { Organization } from "./Organization";
import { deriveGeom } from "./holeMerge";
import type { Env } from "./GolfRound";
import {
  genCode, hashPassword, verifyPassword, needsRehash,
  genRecoveryCodeSet, hashRecoveryCode,
  clientAddr,
} from "./security";
import { normEnv, can } from "./org";
import { roundOver } from "../src/lib/liveNow";
import { computeField, computeLiveField, groupKey, cupFieldRounds, leagueFieldRound, paceOnlyState, resolveFacilities, tvKeys } from "../src/lib/paceField";
import { tvPayload, normPaceSettings, TV_KEEP_MS, PACE_SOURCES, layoutOf, type PaceSource } from "../src/lib/pace";
import { beforeOf, buildPaceReport, buildScoringStats, playedAt, publishable } from "../src/lib/paceReport"; import { midnightIn, validTz } from "../src/lib/tz";
import { buildCourseIntel } from "../src/lib/courseIntel";
import { validateCard, geometryVsCard } from "../src/lib/courseQA";
import { assessCard, yardageAlerts } from "../src/lib/scorecardTrust"; // PAR9
import { sanitizePrinted, rankCandidates, decide, candidateTokens, nameTokens } from "../src/lib/courseIdentify";
import { visionReplyToScan } from "../src/lib/scorecardImport";
import { mapScope, legacyMapKey, scopedMapKey, associateCourse, teeBoxes, sameCourseName } from "../src/lib/teeAssoc";
import { selectedTeeRows, assocReport, assocSummary, cardFromRecord, mapIssues, identityKey, identityFor, geoSigOf, measureHole, parseHoleRef, groupHoles, groupMatchesName, structuralEvidence, structSummary, declaredUnit, inferNumbering, pickLoopByCard, type CardHole } from "../src/lib/holeAssoc"; // P12 §2 / P12R3
import { fillMap, groundOf } from "./mapFill"; // Course Workspace: Build Course
import { KINDS, cleanBatch, shipped, withAdded } from "./preparedData";
import { STATES, groundQuery, nextRow, readCourse, stateQuery, surveyCounts, preparedRows, surveyRows, type SurveyJob } from "./stateSurvey";
import { SHAPES, closedRing, endsApart, nearPart, toLine, type Whole } from "../src/lib/holeShapes";
import { loadCourseMap, resolveIdent, stampAssoc, mapKeysFor, keysForRequest, type IdentAt, type MapDeps, type MapLoad } from "./sharedMap"; // P12 round 3
import { buildReport } from "./mapCenter"; // P12R3 — Mapping Center
import { projectDisplayMap, displayStateOf, displayMarkerHoles, displayCourseKey, layoutLabel, type DisplayCourseRef } from "./displayCourse"; // DISPLAY-B
import { guestTag, validCoord, PIN_RATES } from "./pinSuggest"; // P12R3 — golfer pin suggestions
import { idMapKey, validCourseId, validLayout, courseMapIdent, courseLayouts, claimConfirmText, type MapIdent } from "../src/lib/courseMapIdentity"; // WS-CID / LGCID
import { isMapped, isPlayable, toFinish } from "../src/lib/courseReady"; // the four words for how ready a course is
import { sha256Hex, parseRegLinkId, mintRegLinkId } from "./registration";
import { handleTournamentApi, syncTournamentHistory } from "./tournamentRoutes";
import { goneRes, handleCompDelete, healIndex, listRefusal } from "./compDelete"; // P15-E
import { handleRepeat } from "./repeatOuting"; // P18 M6
import { handleFacilityCompApi } from "./facilityRoutes"; // COURSE-COMP (FACSEC8: rotateFacilityKeys removed)
import { ownerOf, golferOrganizer, organizerKey, normOwner, facilityMember } from "./facilityAuth.ts"; // [INTEL-NAV] club vs private competitions feed intelligence once
import { tourRoundGet } from "./tourT6Routes"; // T6 — tournament round privacy
import { projectionDedup, intelSummary, type IntelRound } from "../src/lib/intelDedup"; // [INTEL-NAV]
import { aliasMap, unalias, unaliasKey, scrubCodes, stripPrivate, sharedProgress, identTokens, cupIdentTokens, bindAliasStore } from "./intelUnify"; // [INTEL-NAV] [INTEL8] bindAliasStore
import { TOUR_CHILD_MAX, childCodes } from "./intelChildren"; // [INTEL8]
import { tvRevokeAll } from "./cup9Tv"; // CUP9 — clubhouse display socket revocation
import { tvSid, tvCodes, tvTourBoards } from "./tourShareRoutes"; // GAP3 — branding of displayed tournaments
import { meterEnv, meterRoute } from "./doMeter"; // SPECT — bench meter (TEST_MODE + DO_METER only)
import { handleStoreAdmin, journalEnabled } from "./storeRelease.ts"; // STORE2
import { adminCfg, adminRouteRole, keyFingerprint, ADMIN_TOKEN_PREFIX, type AdminRole } from "./adminAuth"; // P12R3
import { entitlementCheck, notEntitled, type Feature } from "./entitlements"; // P12 final (H)
import { opsOn, opsCount, opsFlush } from "./opsHealth"; // P12 final (H)
import { scanSimCard } from "./simScan.ts"; import { intakeSim } from "./simIntake.ts"; // simulator golf

export { GolfRound, CourseCatalog, UserProfile, League, CupEvent, AccountCred, RateLimit, Organization };

const BUILD = "v133";

// genCode now lives in security.ts (unbiased, rejection-sampled) and is imported above.

const GOLF_API = "https://api.golfcourseapi.com/v1";
const GOLFCORE = "https://api.golfcore.org/v1"; // scorecards + accurate stroke index (no geometry)
const catalog = (env: Env) => env.COURSE_CATALOG.get(env.COURSE_CATALOG.idFromName("global"));

// ---- Username + password auth (login layer on top of the passwordless id/secret accounts) ----
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const normUser = (u: any) => String(u || "").trim().toLowerCase();
const credStub = (env: Env, uname: string) => env.ACCOUNT_CRED.get(env.ACCOUNT_CRED.idFromName("cred:" + uname));
// The address every ":ip:" bucket is keyed on: IPv4 in full, IPv6 as its /64 (one customer holds the whole /64).
const clientIp = (request: Request): string => clientAddr(request);
// GAP-4f — the rate limits added to close the documented gaps (docs/review/p12/final/COMMERCIAL_READINESS.md §11).
// Rules they all follow:
//  - generous: sized for a clubhouse network on an outing day, far above what one golfer or one group does;
//  - FAIL OPEN: if the limiter cannot be reached the request proceeds (rateLimited required:false / rateOver);
//    none of these may ever be the reason a golfer cannot start or score a round;
//  - a signed-in caller is counted per ACCOUNT, so golfers sharing one network address do not share one budget;
//  - an address-keyed limit is applied only when the platform told us a real client address (cf-connecting-ip is
//    always set in production and is never loopback there). Without one, or on a local harness where every caller
//    is 127.0.0.1, all callers would fall into one shared bucket, so no address limit is applied.
const ipKnown = (request: Request): boolean => { const ip = request.headers.get("cf-connecting-ip") || ""; return !!ip && !/^(127\.|::1$|::ffff:127\.)/.test(ip); };
const softLimited = async (env: Env, buckets: { key: string; windowMs: number; max: number }[]): Promise<boolean> => buckets.length ? (await rateLimited(env, buckets, { required: false })).limited : false;
/** The round's (or Cup's) own record of sharing with THIS club ends too; one shared with another club is untouched. Tried twice. */
const paceDetach = async (env: Env, type: string, code: string, orgId: string): Promise<void> => {
  const ns: any = type === "cup" ? env.CUP_EVENT : env.GOLF_ROUND;
  for (let i = 0; i < 2; i++) { const r = await ns.get(ns.idFromName(code)).fetch("https://do/pace-detach-org", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId }) }).catch(() => null); if (r?.ok) return; }
};
const RL_TOO_MANY = (what: string) => Response.json({ ok: false, error: "rate-limited", retryable: true, message: `Too many ${what} from here in the last hour. Try again in a few minutes.` }, { status: 429, headers: { "cache-control": "no-store" } });
// Outside-provider lookups (course search, geocode, weather, live hole-map build) on a CACHE MISS only: 1,200 per ten
// minutes per address. Over it, the caller still gets everything already cached or in the catalog; only the new
// outside request is skipped (and never cached as a miss). Scoring does not depend on any of these.
// (PROV_LIMIT lowers the figure for the test harness only: it is read only when TEST_MODE is "1".)
const provBucket = (env: Env, request: Request) => ({ key: "prov:ip:" + clientIp(request), windowMs: 600000, max: ((env as any).TEST_MODE === "1" && Number((env as any).PROV_LIMIT)) || 1200 });
const provOver = async (env: Env, request: Request): Promise<boolean> => { if (!ipKnown(request)) return false; try { return await rateOver(env, provBucket(env, request)); } catch { return false; } };
const provCount = (env: Env, ctx: ExecutionContext, request: Request) => { if (ipKnown(request)) ctx.waitUntil(rateLimited(env, [provBucket(env, request)], { required: false }).then(() => null, () => null)); };
const ipTag = async (request: Request): Promise<string> => { const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ip:" + clientIp(request)))); return "addr:" + [...d.slice(0, 5)].map((x) => x.toString(16).padStart(2, "0")).join(""); };
// Shared rate-limit rejection: 503 when the required limiter is unavailable (fail closed), else 429.
const rlReject = (rl: { unavailable: boolean }) =>
  rl.unavailable
    ? Response.json({ ok: false, error: "Sign-in protection is temporarily unavailable. Please try again shortly." }, { status: 503 })
    : Response.json({ ok: false, error: "Too many attempts — try again shortly." }, { status: 429 });
// Password hashing (versioned PBKDF2) + recovery-code helpers now live in security.ts, imported above.

// Validate an account by its id + secret headers; returns the DO stub or null.
// R2-F1 — trusted-context forwarding. Build an internal DO request body from a STRICT allowlist of
// client-supplied mutation fields, then force the authenticated context (actorId/orgId/code/env) LAST so a
// client can never override it by injecting those keys. Used for every registration + scoring staff path.
function pickFields(src: any, allow: readonly string[]): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  if (src && typeof src === "object") for (const k of allow) if (src[k] !== undefined) o[k] = src[k];
  return o;
}
function staffForward(src: any, allow: readonly string[], trusted: Record<string, unknown>): string {
  return JSON.stringify({ ...pickFields(src, allow), ...trusted }); // trusted LAST — authoritative, non-overridable
}
// [COMMISH] plain JSON pass-through (no-store) for League DO answers.
const pass0 = (r: Response) => new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
// Fields the registration/scoring DO handlers legitimately read from the client.
const REG_MUTATE_FIELDS = ["action", "regId", "golferId", "teamName", "name", "email", "phone", "checkedIn", "override", "forceWaitlist", "opId", "golfers", "kind", "patch"] as const;
const SCORING_FIELDS = ["golferId", "group", "size", "confirm", "updates", "override", "name", "all", "start", "enabled", "mode", "accountId", "id"] as const;
const IMPORT_FIELDS = ["rows", "commit", "importId", "includeGroups"] as const;

async function accountAuth(env: Env, request: Request): Promise<{ id: string; secret: string; stub: DurableObjectStub } | null> {
  const id = request.headers.get("x-account-id") || "", secret = request.headers.get("x-account-secret") || "";
  if (!id || !secret) return null;
  const stub = env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id));
  try { const r = await stub.fetch("https://do/auth", { headers: { "x-secret": secret } }); if (!r.ok) return null; } catch { return null; }
  return { id, secret, stub };
}

// P12R3 — THE platform-administration gate. Every /api/admin/* route (and the three other platform-key routes) is
// authorized here and nowhere else. Two credentials exist (see adminAuth.ts for the switches):
//   - an admin SESSION: a short-lived signed token an account holding the platform-admin role exchanged its normal
//     account sign-in for. Sent as x-admin-session (or in x-admin-key, where the token's prefix tells it apart).
//     Verified by the catalog object on every request, which re-reads the account's CURRENT role.
//   - the shared ADMIN_KEY: unchanged by default; "recovery" (break-glass, audited as such) or "off" by env.
// `actor` is what the audit trail records; `legacy` is the unchanged shared-key behaviour (audit text as before).
type AdminPrincipal = { kind: "key" | "recovery" | "account"; actor: string; account: string | null; role: AdminRole; legacy: boolean; exp?: number };
const adminAuthCall = async (env: Env, body: any): Promise<any> => { try { return await (await catalog(env).fetch("https://do/adminauth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json(); } catch { return { ok: false, error: "unavailable" }; } };
// P12 final (H) — THE entitlement check (worker/entitlements.ts). Every commercial gate goes through this one call.
const entitled = (env: Env, subject: string, feature: Feature, plan?: unknown) =>
  entitlementCheck(async (body) => (await catalog(env).fetch("https://do/entitle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json(), subject, feature, plan);
async function adminPrincipal(env: Env, request: Request): Promise<AdminPrincipal | { deny: 401 | 403 }> {
  const cfg = adminCfg(env);
  const sess = request.headers.get("x-admin-session") || "", key = request.headers.get("x-admin-key") || "";
  const token = sess.startsWith(ADMIN_TOKEN_PREFIX) ? sess : key.startsWith(ADMIN_TOKEN_PREFIX) ? key : "";
  if (cfg.accounts && token) {
    const v = await adminAuthCall(env, { op: "verify", token });
    return v && v.ok ? { kind: "account", actor: `acct:${v.account}`, account: v.account, role: v.role, legacy: false, exp: v.exp } : { deny: 401 };
  }
  if (!token && key && env.ADMIN_KEY && key === env.ADMIN_KEY && (cfg.keyMode === "primary" || cfg.keyMode === "recovery")) {
    const fp = await keyFingerprint(key);
    return cfg.keyMode === "primary" ? { kind: "key", actor: `admin-key:${fp}`, account: null, role: "owner", legacy: true } : { kind: "recovery", actor: `recovery-key:${fp}`, account: null, role: "owner", legacy: false };
  }
  // A signed-in account with no admin credential is told it is not allowed (403); anyone else is unauthenticated (401).
  if (cfg.accounts && request.headers.get("x-account-id") && (await accountAuth(env, request).catch(() => null))) return { deny: 403 };
  return { deny: 401 };
}
// Routes whose own audit row already carries the actor; every other admin write gets a generic "admin-action" row.
// (mapdraft stores its author on the private draft and mappreview writes nothing: neither is a published change.)
// P13 — the corrected scorecard of the course and tee an everyday round was played on, when it differs from the one the
// round carries. Only a card a person or an official source stands behind (corrected, verified or authoritative) is
// offered: an unproven catalog record is no reason to doubt the card a golfer played from. Reads the catalog only.
async function newerCard(env: any, view: any): Promise<{ card: any; changes: { hole: number; field: "par" | "si" | "yards"; from: number; to: number }[] } | null> {
  try {
    const cid = view?.current?.courseId, tee = String(view?.current?.teeName || ""), mine: any[] = view?.card?.holes || []; if (!validCourseId(cid) || !mine.length || view.card.nines) return null;
    const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(cid)}`)).json(); if (!rec?.found || !Array.isArray(rec.holes)) return null;
    if (!(rec.verified || rec.authoritative || (rec.corrections || []).some((c: any) => c?.mode !== "location"))) return null;
    const order = mine.map((h) => ({ num: h.num, nine: h.nine || null })), tees: any[] = Array.isArray(rec.tees) ? rec.tees : [];
    const pick = (src: any[]) => { const hs = order.map((o) => src.find((x: any) => Number(x?.num) === Number(o.num) && String(x?.nine || "") === String(o.nine || ""))); return hs.every((h: any) => h && Number(h.par) >= 3 && Number(h.par) <= 6) ? hs.map((h: any) => ({ num: Number(h.num), par: Number(h.par), si: Number(h.si) || 0, yards: Number(h.yards) || 0, ...(h.nine ? { nine: h.nine } : {}) })) : null; };
    const own = tees.length ? resolveTeeCard(tees, tee, view.card.category, order) : null; if (tees.length && !own) return null; // the tee is no longer on the card: nothing to compare
    let holes = pick(own ? own.holes : rec.holes); if (!holes) return null;
    if (holes.some((h) => !h.si)) holes = holes.map((h, i) => ({ ...h, si: Number(mine[i].si) || 0 })); // the catalog has no complete index: keep the round's
    if (rec.unit === "m") holes = holes.map((h, i) => ({ ...h, yards: Number(mine[i].yards) || 0 })); // a card printed in metres never replaces yards
    const changes: any[] = []; holes.forEach((h, i) => { for (const f of ["par", "si", "yards"] as const) { const from = Number(mine[i][f]) || 0; if (h[f] && h[f] !== from) changes.push({ hole: h.num, field: f, from, to: h[f] }); } });
    if (!changes.length) return null;
    const list = tees.map((t) => ({ name: t.name, holes: pick(t.holes || []), rating: t.rating ?? null, slope: t.slope ?? null, ...(t.cats ? { cats: t.cats } : {}) })).filter((t) => t.holes);
    return { changes, card: { courseName: view.current.courseName || rec.name, courseWhere: rec.where || "", courseId: cid, course: holes, teeName: tee, teeCategory: view.card.category, rating: own ? own.rating ?? null : null, slope: own ? own.slope ?? null : null, lat: rec.lat ?? null, lng: rec.lng ?? null, tees: list.length ? list : null } };
  } catch { return null; }
}
// The course scorecard reader (Workers AI). What it cannot read stays empty.
async function readCourseCard(env: Env, request: Request, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  try {
    // P0 live-deploy safety: same per-IP rate limit + upload cap as the scorecard scanner (both hit Workers AI).
    if ((await rateLimited(env, [
      { key: "scan:ip:" + clientIp(request), windowMs: 600000, max: 40 },
      { key: "scan:global", windowMs: 600000, max: 600 },
    ], { required: true })).limited) return Response.json({ error: "rate-limited" }, { status: 429 });
    const SCAN_MAX_BYTES = 8 * 1024 * 1024;
    const clen = Number(request.headers.get("content-length") || 0);
    if (clen && clen > SCAN_MAX_BYTES) return Response.json({ error: "too-large" }, { status: 413 });
    ctx.waitUntil(catalog(env).fetch("https://do/bump", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "scan" }) }).catch(() => {}));
    const wantNines = !!url.searchParams.get("nines"); // ?nines=3 → read a 27-hole / three-nines card
    const want9 = url.searchParams.get("holes") === "9"; // ?holes=9 → a nine-hole course
    const HOLES = want9 ? 9 : 18;
    const buf = await request.arrayBuffer();
    if (buf.byteLength > SCAN_MAX_BYTES) return Response.json({ error: "too-large" }, { status: 413 });
    const bytes = new Uint8Array(buf);
    const image = [...bytes]; // byte array for the small vision model
    let bin = ""; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const dataUrl = `data:image/jpeg;base64,${btoa(bin)}`; // data URL for Llama 4 Scout
    const prompt =
      'You read golf scorecards. Look at the image and return STRICT JSON only — no prose, no code fences — in exactly this shape: ' +
      '{"name":"<course name>","par":[18 numbers],"handicap":[18 numbers],"tees":[{"name":"<tee or color name>","yards":[18 numbers]}]}. ' +
      '"par" = the Par for holes 1 to 18 in order. "handicap" = the stroke-index / handicap row, usually labelled HANDICAP, HCP, HDCP, S.I., SI, INDEX or STROKE — a ranking of hole difficulty where the numbers 1 to 18 EACH APPEAR EXACTLY ONCE across the 18 holes. Read THAT row for holes 1 to 18 in order; do not copy par or yardage into it, and if men and women handicap rows both exist use the men\'s (first) row. Return 18 distinct numbers 1 to 18. ' +
      '"tees" = ONE entry for EACH tee box / colored row on the card (for example Black, Blue, White, Gold, Red, Orange, Teal); "yards" = that row\'s yardage for holes 1 to 18 in order. ' +
      'Read left to right, front nine then back nine. Ignore the OUT, IN and TOTAL subtotal columns — give only the 18 real hole numbers. If a value is unreadable use 0. Return only the JSON.';
    const prompt9 =
      'You read golf scorecards. This card is a NINE-hole course — holes 1 to 9 only. Return STRICT JSON only — no prose, no code fences — in exactly this shape: ' +
      '{"name":"<course name>","par":[9 numbers],"handicap":[9 numbers],"tees":[{"name":"<tee or color name>","yards":[9 numbers]}]}. ' +
      '"par" = the Par for holes 1 to 9 in order. "handicap" = the stroke-index / handicap rank for holes 1 to 9 in order. ' +
      '"tees" = ONE entry for EACH tee box / colored row, each with 9 yardages for holes 1 to 9. There may be SEVERAL yardage rows stacked beneath each other (one per tee) even if only the first is labelled "YARDS" or "YARDAGE" — return EACH full row as its own tee entry, in top-to-bottom order. SKIP any row that is blank or has only one or two numbers. ' +
      'Do NOT invent a back nine or holes 10 to 18 — this course has only 9 holes. Ignore the OUT and TOTAL subtotal columns. If a value is unreadable use 0. Return only the JSON.';
    const ninePrompt =
      'You read golf scorecards. This card is a 27-hole course made of SEPARATE nine-hole courses, each with its OWN name (for example "The Callow", "The Meath", "The Birr"), its own Par row (9 values), its own Handicap / stroke-index row (values 1 to 9), and one or more tee rows (e.g. Black, Blue, White, Red) each with 9 yardages. ' +
      'Return STRICT JSON only — no prose, no code fences — in exactly this shape: {"nines":[{"name":"<nine name>","par":[9 numbers],"handicap":[9 numbers],"tees":[{"name":"<tee>","yards":[9 numbers]}]}]}. ' +
      'Include one object per nine, in the order they appear. Each "par", "handicap" and "yards" array has exactly 9 values for holes 1 to 9 of THAT nine. Ignore OUT / IN / TOTAL columns. If a value is unreadable use 0. Return only the JSON.';

    // The vision model is inconsistent on dense cards — read a few times and keep the best.
    // Structured-output schema so the strong model returns clean, parseable JSON.
    const schema = {
      type: "object",
      properties: {
        name: { type: "string" },
        par: { type: "array", items: { type: "number" } },
        handicap: { type: "array", items: { type: "number" } },
        tees: { type: "array", items: { type: "object", properties: { name: { type: "string" }, yards: { type: "array", items: { type: "number" } } }, required: ["name", "yards"] } },
      },
      required: ["par", "tees"],
    };
    const ninesSchema = {
      type: "object",
      properties: {
        name: { type: "string" },
        nines: { type: "array", items: { type: "object", properties: {
          name: { type: "string" },
          par: { type: "array", items: { type: "number" } },
          handicap: { type: "array", items: { type: "number" } },
          tees: { type: "array", items: { type: "object", properties: { name: { type: "string" }, yards: { type: "array", items: { type: "number" } } }, required: ["name", "yards"] } },
        }, required: ["name", "par", "tees"] } },
      },
      required: ["nines"],
    };
    const usePrompt = wantNines ? ninePrompt : want9 ? prompt9 : prompt;
    const useSchema = wantNines ? ninesSchema : schema;
    const useBuild = wantNines ? buildNines : (p: any) => buildCard(p, HOLES);
    const asText = (resp: any) => (typeof resp === "string" ? resp : resp ? JSON.stringify(resp) : "");
    // Runners take a prompt/schema so we can also use them for a focused stroke-index read.
    const runScout = async (p: string = usePrompt, schema: any = useSchema) => {
      const out: any = await env.AI.run("@cf/meta/llama-4-scout-17b-16e-instruct", {
        messages: [{ role: "user", content: [{ type: "text", text: p }, { type: "image_url", image_url: { url: dataUrl } }] }],
        max_tokens: 2400, temperature: 0.1, guided_json: schema,
      });
      return asText(out?.response);
    };
    const runSmall = async (p: string = usePrompt) => {
      const out: any = await env.AI.run("@cf/meta/llama-3.2-11b-vision-instruct", { image, prompt: p, max_tokens: 2200 });
      return asText(out?.response);
    };
    // Moondream 3.1 is an OCR/structured-output-specialised vision model — a strong second read.
    const runMoondream = async (p: string = usePrompt) => {
      const out: any = await env.AI.run("@cf/moondream/moondream3.1-9B-A2B", { task: "query", image: dataUrl, question: p, max_tokens: 2400, temperature: 0.1 });
      return asText(out?.answer);
    };

    // One solid full-card read gets par + yardages (those read reliably). SI is handled separately.
    let best: any = null;
    const early = wantNines ? 5000 : 2000;
    for (const run of [runScout, runMoondream]) {
      let text = ""; try { text = await run(); } catch { continue; }
      const r = useBuild(extractJson(text));
      if (r && (!best || r.score > best.score)) best = r;
      if (best && best.score >= early) break;
    }
    if (!best || best.score < early) {
      let text = ""; try { text = await runSmall(); } catch { /* */ }
      const r = useBuild(extractJson(text));
      if (r && (!best || r.score > best.score)) best = r;
    }
    if (!best || best.score === 0) return Response.json({ error: "unreadable" }, { status: 422 });

    // ---- Dedicated stroke-index pass (single/9-18-hole cards) ----
    // Read ONLY the handicap row a couple more times and reconcile all reads into one correct
    // 1..N permutation. This is the part a whole-card read gets wrong most often.
    if (!wantNines && best.payload?.holes?.length) {
      const nH = best.payload.holes.length;
      const siPrompt =
        `Look ONLY at the single row on this golf scorecard labelled Handicap, Hcp, HDCP, H.C.P, S.I., SI, Index or Stroke. ` +
        `Return STRICT JSON only: {"handicap":[${nH} numbers]} — the stroke-index rank for holes 1 to ${nH} in order, left to right. ` +
        `It is a difficulty ranking where no number appears twice: ${nH === 9 ? "the numbers 1 to 9, or only odd or only even numbers up to 18" : `the numbers 1 to ${nH} EACH APPEAR EXACTLY ONCE`}. Read each cell carefully, column by column. ` +
        `Ignore the Par row, every yardage row, the course name and the OUT / IN / TOTAL columns. Return only the JSON.`;
      const siSchema = { type: "object", properties: { handicap: { type: "array", items: { type: "number" } } }, required: ["handicap"] };
      const readHcp = async (runner: (p: string, s?: any) => Promise<string>) => {
        try { const j = extractJson(await runner(siPrompt, siSchema)); return placeRow(j?.handicap, nH, "si"); }
        catch { return null; }
      };
      const cands: number[][] = [];
      if (best.siOk) cands.push(best.payload.holes.map((h: any) => h.si || 0)); // trust the full-card SI only if it was already clean
      // At the same time: the printed values that are no hole's own (ratings, slopes, totals) and a women's row. Two readers, and only what they do not disagree on is kept.
      const readExtras = async (runner: (p: string, s?: any) => Promise<string>) => { try { return extractJson(await runner(extrasPrompt(nH), extrasSchema)); } catch { return null; } };
      const [f1, f2, e1, e2] = await Promise.all([readHcp(runScout), readHcp(runMoondream), readExtras(runScout), readExtras(runMoondream)]);
      const si = reconcileSI(siReadings([...cands.map((cells) => ({ cells, sure: true })), f1, f2]), nH);
      if (si) {
        best.payload.holes.forEach((h: any, i: number) => { h.si = si[i]; });
        (best.payload.tees || []).forEach((t: any) => (t.holes || []).forEach((h: any, i: number) => { if (i < nH) h.si = si[i]; }));
        if (si.every((v) => v > 0)) delete best.payload.siUnread; else best.payload.siUnread = true;
      }
      addExtras(best.payload, [e1, e2]);
    } else if (wantNines && best.payload?.nines?.length > 1) { // the ratings of two nines together, read twice like the other printed values
      const read = async (runner: (p: string, s?: any) => Promise<string>) => { try { return extractJson(await runner(pairsPrompt, pairsSchema)); } catch { return null; } };
      addPairs(best.payload, await Promise.all([read(runScout), read(runMoondream)]));
    }
    return Response.json(best.payload);
  } catch (e: any) {
    return Response.json({ error: "failed", detail: String(e?.message || e).slice(0, 300) }, { status: 500 });
  }
}
// What is known of one course's scorecard, checks and map: read by the Course Workspace, and (its scorecard part only) by a club that may edit the course.
async function courseQa(env: Env, id: string, wantTee: string | null, live: boolean): Promise<Response> {
  const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(id)}`)).json().catch(() => ({ found: false }));
  if (!rec || !rec.found) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
  const card = { holes: rec.holes || [], tees: rec.tees || [], defaultTee: rec.defaultTee };
  const report = validateCard(card);
  let map: any = null, mapSource = "none";
  if (rec.lat != null && rec.lng != null) {
    // WS-G: course-scoped key, legacy fallback WITHOUT migrating (QA stays read-only).
    const mk = mapKeysFor(Number(rec.lat), Number(rec.lng), rec.name, (rec.holes || []).length, false, validCourseId(rec.id) ? { cid: rec.id, layout: null } : null); // WS-CID
    try { const sm: any = await (await catalog(env).fetch(`https://do/getmap?${mk.q}`)).json(); if (sm && sm.found && sm.map) { map = sm.map; mapSource = `saved (${sm.provenance || "osm"}${sm.verified ? ", verified" : ""}, v${sm.version || 1}${sm.via === "legacy" && mk.key !== mk.legacy ? ", legacy key" : sm.via === "scoped" && mk.ident ? ", name key" : ""})`; } else if (sm && sm.reason && sm.reason !== "no earlier map") mapSource = `none (earlier map not assigned: ${sm.reason})`; } catch { /* */ }
    if (!map && live) { try { map = await (await holeMapFor(Number(rec.lat), Number(rec.lng), (rec.holes || []).length, rec.name)).json(); mapSource = "live OSM"; } catch { /* */ } }
  }
  const teeNames = (rec.tees || []).map((t: any) => t.name);
  const tee = wantTee || rec.defaultTee || teeNames[0] || null;
  const geo = map && map.available !== false ? geometryVsCard(card, map, { tee, courseLat: rec.lat, courseLng: rec.lng }) : null;
  // WS-G — tee-box association per hole for every card tee (confidence + reasons; verified ones marked).
  const layoutOk = !(geo && geo.facility.some((f: any) => f.code === "boundary-par" && f.severity === "error"));
  const teeAssoc = map && map.available !== false ? associateCourse(card, map, { layoutOk }) : null;
  // PAR9 — scorecard trust (par integrity, swaps, placeholders, conflicts incl. map par tags as evidence) + yardage alerts.
  const trust = assessCard(card, { provenance: rec.provenance, verified: rec.verified, candidates: rec.candidates || null, corrections: rec.corrections || null, mapHoles: map && Array.isArray(map.holes) ? map.holes : null });
  const tRow = (rec.tees || []).find((t: any) => t.name === tee);
  // P12R3 — a card recorded in metres is compared with the mapped yards in yards (the alert text states yards)
  const qUnit = declaredUnit(tRow) || declaredUnit(rec);
  const ydAlerts = map && Array.isArray(map.holes) && tRow ? yardageAlerts(qUnit === "m" ? (tRow.holes || []).map((h: any) => (Number(h?.yards) > 0 ? { ...h, yards: Math.round(Number(h.yards) * 1.0936133) } : h)) : tRow.holes || [], map.holes) : [];
  return Response.json({ ok: true, version: rec.version, checked: rec.checked || null, name: rec.name, where: rec.where, unit: rec.unit || null, draft: !!rec.draft, archived: !!rec.archived, cardDraft: rec.cardDraft || null, sources: rec.ext || {}, cardFull: { holes: rec.holes || [], tees: rec.tees || [], defaultTee: rec.defaultTee || null }, scanIssues: Array.isArray(rec.scanIssues) ? rec.scanIssues.length : 0, corrections: (rec.corrections || []).map((c: any) => ({ ...c, previous: undefined })), trust: { status: trust.status, confidence: trust.confidence, parErrors: trust.parErrors, summary: trust.summary, holes: trust.holes, issues: trust.issues.filter((i) => i.severity !== "info"), notes: trust.issues.filter((i) => i.severity === "info" && (i.code === "source-conflict" || i.code === "map-par-conflict")).map((i) => i.msg) }, yardageAlerts: ydAlerts, cardUnit: rec.unit || null, cardUnitRecorded: !!rec.unitRecorded, teeAssoc, mapSaved: mapSource.startsWith("saved"), course: { id: rec.id, name: rec.name, where: rec.where, lat: rec.lat, lng: rec.lng, provenance: rec.provenance, verified: rec.verified, version: rec.version, defaultTee: rec.defaultTee, tees: teeNames, holes: (rec.holes || []).length },
    candidates: (rec.candidates || []).map((c: any) => ({ provenance: c.provenance, tees: (c.tees || []).map((t: any) => t.name), holes: (c.holes || []).length })),
    card: report, map: { source: mapSource, holes: map && Array.isArray(map.holes) ? map.holes.length : 0, courses: map?.counts?.courses ?? null }, geometry: geo });
}
const ADMIN_SELF_AUDITED = new Set(["/api/admin/courses/scan", "/api/admin/courses/access", "/api/admin/account-deletions", "/api/admin/courses/create", "/api/admin/courses/publish", "/api/admin/courses/package", "/api/admin/course-claims", "/api/admin/courses/archive", "/api/admin/courses/geoqa", "/api/admin/courses/mapedit", "/api/admin/courses/merge", "/api/admin/courses/unmerge", "/api/admin/courses/correct", "/api/admin/courses/location", "/api/admin/courses/conflicts/resolve", "/api/admin/courses/suggestion", "/api/admin/courses/claimmap", "/api/admin/courses/mapresolve", "/api/admin/courses/mappublish", "/api/admin/courses/maprestore", "/api/admin/courses/mapdraft", "/api/admin/courses/mappreview", "/api/admin/courses/looplink", "/api/admin/administrators", "/api/admin/courses/mapcenter/task", "/api/admin/entitlements"]);
/** Returns the authorized principal, or the Response to send. Also answers the three sign-in routes itself. */
async function adminGate(env: Env, request: Request, ctx: ExecutionContext, path: string): Promise<AdminPrincipal | Response> {
  const cfg = adminCfg(env), method = request.method;
  const noStore = { "cache-control": "no-store" };
  // What this deployment offers and whether THIS account holds the role (the SPA uses it only to decide what to show).
  if (path === "/api/admin/access" && method === "GET") {
    let role: string | null = null;
    if (cfg.accounts) { const a = await accountAuth(env, request).catch(() => null); if (a) role = (await adminAuthCall(env, { op: "role", account: a.id })).role || null; }
    return Response.json({ ok: true, accounts: cfg.accounts, key: cfg.keyMode === "primary" || cfg.keyMode === "recovery", role }, { headers: noStore });
  }
  // Sign in / renew: a normal account sign-in that holds the role is exchanged for a short-lived admin session.
  if (path === "/api/admin/session" && method === "POST") {
    if (!cfg.accounts) return new Response("Not found", { status: 404 });
    const a = await accountAuth(env, request).catch(() => null); if (!a) return Response.json({ ok: false, error: "unauthorized" }, { status: 401, headers: noStore });
    const r = await adminAuthCall(env, { op: "issue", account: a.id });
    ctx.waitUntil(adminAuthCall(env, { op: "audit", auditOp: r && r.ok ? "admin-signin" : "admin-signin-refused", key: SIGNIN_AUDIT_KEY, by: "acct:" + a.id, detail: { how: "account", ...(r && r.ok ? { role: r.role } : { error: r?.error || "forbidden" }) } })); // GAP-4f
    if (!r || !r.ok) return Response.json({ ok: false, error: r?.error === "unavailable" ? "unavailable" : "forbidden" }, { status: r?.error === "unavailable" ? 503 : 403, headers: noStore });
    return Response.json({ ok: true, token: r.token, account: r.account, role: r.role, exp: r.exp, ttlMs: r.ttlMs }, { headers: noStore });
  }
  // GAP-4f — wrong shared-key attempts: 10 per ten minutes per address, checked BEFORE the key is compared (so the
  // answer to an eleventh guess says nothing about the key). Fails open; an administrator is never a golfer mid-round.
  const keyTry = request.headers.get("x-admin-key") || "";
  const keyGuess = !!keyTry && !keyTry.startsWith(ADMIN_TOKEN_PREFIX) && ipKnown(request);
  const badKeyB = { key: "adminbad:ip:" + clientIp(request), windowMs: 600000, max: 10 };
  if (keyGuess && (await rateOver(env, badKeyB).catch(() => false))) return Response.json({ ok: false, error: "rate-limited", message: "Too many wrong attempts. Try again in a few minutes." }, { status: 429, headers: noStore });
  const p = await adminPrincipal(env, request);
  const signAudit = async (op: string, by: string, detail: any) => adminAuthCall(env, { op: "audit", auditOp: op, key: SIGNIN_AUDIT_KEY, by, detail });
  if ("deny" in p && keyGuess) { await rateLimited(env, [badKeyB], { required: false }).catch(() => null); ctx.waitUntil(ipTag(request).then((t) => signAudit("admin-key-refused", t, { route: path.replace("/api/admin/", "") }))); }
  if (path === "/api/admin/check" && method === "POST") {
    if (!("deny" in p)) ctx.waitUntil(signAudit("admin-signin", p.actor, { how: p.kind })); // GAP-4f: the sign-in itself is on record
    return Response.json({ ok: !("deny" in p), configured: !!env.ADMIN_KEY });
  }
  if ("deny" in p) return Response.json({ ok: false, error: p.deny === 403 ? "forbidden" : "unauthorized" }, { status: p.deny });
  if (adminRouteRole(path, method) === "owner" && p.role !== "owner") return Response.json({ ok: false, error: "forbidden", message: "This needs a platform owner." }, { status: 403 });
  // P12R3 (review) — server-side sign-out: the token presented (and every earlier token of that account) stops working now.
  if (path === "/api/admin/session/end" && method === "POST") { if (p.kind === "account") { const t = (request.headers.get("x-admin-session") || "").startsWith(ADMIN_TOKEN_PREFIX) ? request.headers.get("x-admin-session") : request.headers.get("x-admin-key"); await adminAuthCall(env, { op: "end", token: t }); } return Response.json({ ok: true, ended: p.kind === "account" }, { headers: noStore }); }
  if (path === "/api/admin/session" && method === "GET") return Response.json({ ok: true, kind: p.kind, actor: p.actor, account: p.account, role: p.role, exp: p.exp || null }, { headers: noStore });
  // The generic write record: who asked for which admin write (the shared key in its unchanged mode records as before).
  const osmAct = path === "/api/admin/osm-import" ? new URL(request.url).searchParams.get("action") || "status" : ""; // its actions are query-driven, whatever the method
  if (!p.legacy && !ADMIN_SELF_AUDITED.has(path) && (osmAct ? osmAct === "start" || osmAct === "load" || osmAct === "cancel" : method !== "GET")) {
    const b: any = await request.clone().json().catch(() => ({}));
    const id = b && validCourseId(b.id) ? String(b.id) : "";
    ctx.waitUntil(adminAuthCall(env, { op: "audit", auditOp: "admin-action", key: id ? `cid:${id}` : "platform:admin", by: p.actor, detail: { route: path.replace("/api/admin/", "") + (osmAct ? ":" + osmAct : ""), reason: typeof b?.reason === "string" ? b.reason.slice(0, 160) : "" } }));
  }
  return p;
}
// P12R3 — the administrators list (owner only; the gate has already required an owner for this path). Granting and
// revoking need a reason and are audited with the acting account. The account is named by its GS2 username (resolved
// here) or its account id. 404 while account administration is not enabled.
async function handleAdministrators(path: string, request: Request, env: Env, adm: AdminPrincipal): Promise<Response | null> {
  if (path !== "/api/admin/administrators") return null;
  if (!adminCfg(env).accounts) return new Response("Not found", { status: 404 });
  const hdr = { "content-type": "application/json", "cache-control": "no-store" };
  if (request.method === "GET") return new Response(JSON.stringify(await adminAuthCall(env, { op: "list" })), { headers: hdr });
  if (request.method !== "POST") return new Response("Not found", { status: 404 });
  const b = await request.json<any>().catch(() => ({}));
  const action = b.action === "revoke" ? "revoke" : b.action === "grant" ? "grant" : "";
  if (!action) return Response.json({ ok: false, error: "bad-action" }, { status: 400 });
  let account = String(b.accountId || "").trim(), label = "";
  if (!account && b.username) {
    const uname = normUser(b.username);
    if (!USERNAME_RE.test(uname)) return Response.json({ ok: false, error: "no-such-account", message: "No account with that username." }, { status: 404 });
    const rec: any = await (await credStub(env, uname).fetch("https://do/record")).json().catch(() => ({}));
    if (!rec || !rec.exists || !rec.accountId) return Response.json({ ok: false, error: "no-such-account", message: "No account with that username." }, { status: 404 });
    account = String(rec.accountId); label = uname;
  }
  const r = await catalog(env).fetch("https://do/adminauth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: action, account, label, role: b.role, reason: b.reason, by: adm.actor }) });
  return new Response(await r.text(), { status: r.status, headers: hdr });
}

// Produce (and cache) a hole map for a coordinate. Shared by the public route and the admin probe.
// WS-G: `courseName` (optional) scopes the edge cache and lets parseHoleMap prefer the boundary whose OSM name
// matches the course — two courses geocoded to one clubhouse point no longer resolve to the same boundary.
// P12 §2: `card` (the played layout's scorecard rows, when the course is a catalog course) lets the parser choose, at a
// multi-course facility, the course whose holes can actually be that card. It is part of the cache identity.
const cardSig = (card?: CardHole[] | null) => { if (!card || card.length < 3) return ""; let h = 2166136261; for (const c of card) for (const v of [c.num, c.par || 0, c.yardsMin || c.yards || 0, c.yardsMax || c.yards || 0, ...(c.tees || []).map((t) => t || 0)]) { h ^= Number(v) | 0; h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
async function holeMapFor(lat: number, lng: number, wantHoles: number, courseName?: string | null, card?: CardHole[] | null, layout?: string | null, loops?: { nine: string; loop: string; start: [number, number] | null }[] | null, identNs?: string | null, gate?: { over: boolean; count: () => void } | null): Promise<Response> {
  const sc = mapScope(courseName); const cs = cardSig(card); const lay = layout && validLayout(layout) ? layout : null; // P12R3: the nines asked for select OSM loops
  let sc0 = !!sc;
  // P12R3: the administrator's nine -> loop assignments (from the catalog identity only) select the loops; part of the cache identity
  const loopMap = loops && loops.length ? Object.fromEntries(loops.map((x) => [x.nine, { loop: x.loop, start: x.start }])) : null;
  let lh = 2166136261; if (loopMap) for (const ch of JSON.stringify(loops)) { lh ^= ch.codePointAt(0) as number; lh = Math.imul(lh, 16777619); }
  const pOpt = lay || loopMap ? { ...(lay ? { layout: lay } : {}), ...(loopMap ? { loopMap } : {}) } : undefined;
  // P12R3: a name with no Latin letters has no scope ("霞ヶ関カンツリー倶楽部 西コース") but still names the course and its
  // loop; it reaches the parser, and the cache entry is kept apart by a hash of the name.
  // P12R3 (review) — the cache key carries EVERYTHING the parser reads. The scope is Latin-only and 48 characters, so
  // two names that differ outside a-z0-9 ("... 西コース" / "... 東コース") or past the cut used to share one entry while
  // the parser chose a different loop for each: the whole name (NFKC, lower case) is hashed into the key. And a build
  // for a catalog-confirmed identity lives in its own namespace (`i<cid>`), which no unidentified request can write.
  const rawName = String(courseName || "").trim(); const nl = !sc && /\p{L}{2,}/u.test(rawName) ? rawName : null;
  let nh = 2166136261, nh2 = 5381; if (rawName) for (const ch of rawName.normalize("NFKC").toLowerCase()) { const cp = ch.codePointAt(0) as number; nh ^= cp; nh = Math.imul(nh, 16777619); nh2 = (Math.imul(nh2, 33) ^ cp) >>> 0; }
  if (nl) { sc0 = true; }
  const ns = identNs && /^[A-Za-z0-9_:+\/-]{1,120}$/.test(identNs) ? `,i${identNs.replace(/\//g, "~")}` : ",u";
  const hmKey = (sc ? `https://cache/holemap/v20s/${lat.toFixed(4)},${lng.toFixed(4)},${wantHoles},${sc}` : `https://cache/holemap/v20/${lat.toFixed(4)},${lng.toFixed(4)},${wantHoles}`) + (rawName ? `,h${(nh >>> 0).toString(36)}${nh2.toString(36)}` : "") + ns + (cs ? `,c${cs}` : "") + (lay ? `,l${lay}` : "") + (loopMap ? `,m${(lh >>> 0).toString(36)}` : "");
  // GAP-4f — over the provider budget: only an already-cached build is served; the provider is not asked.
  if (gate?.over) { const hit = await cachedOnly(hmKey); if (hit) return hit; throw new Error("provider-throttled"); }
  return cachedJson(hmKey, 7 * 86400, async () => {
    gate?.count();
    // A course fits inside ~2.5km of its center, so we ask only for that plus nearby water.
    const qFull = `[out:json][timeout:20];(way["golf"](around:2500,${lat},${lng});relation["golf"](around:2500,${lat},${lng});way["leisure"="golf_course"](around:2500,${lat},${lng});relation["leisure"="golf_course"](around:2500,${lat},${lng});way["natural"="water"](around:2000,${lat},${lng});relation["natural"="water"](around:2000,${lat},${lng});node["golf"~"^(pin|green|tee)$"](around:2500,${lat},${lng}););out geom;`;
    const servers = [
      "https://overpass.private.coffee/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter",
      "https://overpass-api.de/api/interpreter",
    ];
    const fetchOne = (ep: string, q: string) => {
      const host = ep.split("/")[2];
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 18000);
      return fetch(ep, {
        method: "POST", signal: ctrl.signal,
        headers: { "content-type": "application/x-www-form-urlencoded", "accept": "application/json", "user-agent": GS_UA },
        body: "data=" + encodeURIComponent(q),
      }).then(async (r) => {
        if (!r.ok) throw new Error("overpass-" + r.status + "@" + host);
        const j: any = await r.json(); if (!Array.isArray(j?.elements)) throw new Error("overpass-unread@" + host);
        if (j.remark) { if (j.elements.length > (early?.elements.length || 0)) early = j; throw new Error("overpass-early@" + host); } // it ran out of time or memory: some of the course is missing, and nothing says what
        return j;
      }).finally(() => clearTimeout(timer));
    };
    const errs: string[] = []; let early: any = null; const soon = (m: any) => Response.json(m, m.partial ? { headers: { "x-keep": "600" } } : undefined); // an unfinished map is kept ten minutes, not a week
    // P11 §7 — did ANY OSM source actually answer? "No holes mapped here" (OSM answered, nothing to draw) and "OSM
    // couldn't be reached" (retry later) are different outcomes for the golfer and the admin.
    let answered = false; let detail: any = null; // P12R3: why the parser declined (e.g. the course asked for has no mapped holes)
    const note = (r: any) => { if (r && !r.available && r.reason) detail = { detail: r.reason, ...(r.osmName ? { osmName: r.osmName } : {}) }; };

    // 1) Overpass (fast when the volunteer mirrors are healthy).
    try {
      const data: any = await Promise.any(servers.map((ep) => fetchOne(ep, qFull)));
      answered = true;
      const result: any = parseHoleMap(data, lat, lng, wantHoles, sc0 ? courseName : null, card, pOpt); note(result);
      if (result && result.available) return soon(result);
      errs.push("overpass-empty");
    } catch { errs.push("overpass-failed"); }

    // 2) Fallback: OpenStreetMap's own canonical API. The volunteer Overpass mirrors go up and
    // down, but api.openstreetmap.org is the authoritative server behind the editable map and is
    // far more reliable. It returns raw nodes/ways, which osmMapElements stitches back into the
    // same shape the parser expects. We try a generous box, then a tighter one if that's rejected.
    for (const half of [1700, 1100]) {
      const els = await osmMapElements(lat, lng, half).catch(() => null);
      if (els) answered = true;
      if (els && els.length) {
        const result: any = parseHoleMap({ elements: els }, lat, lng, wantHoles, sc0 ? courseName : null, card, pOpt); note(result);
        if (result && result.available) return soon(result);
      }
    }
    errs.push(answered ? "osm-api-empty" : "osm-api-failed");
    // 3) Nothing better came: what a service sent before it gave up, for this golfer now. `partial`: it is never saved, and asked again soon.
    if (early) { const result: any = parseHoleMap(early, lat, lng, wantHoles, sc0 ? courseName : null, card, pOpt); if (result && result.available) return soon(result); }
    // Neither answer is cached (non-2xx): a course mapped tomorrow, or a mirror back up, is picked up on the next visit.
    return new Response(JSON.stringify({ available: false, reason: answered ? "no-geometry" : "provider-unavailable", error: errs.join("; "), ...(detail || {}) }), { status: answered ? 404 : 503, headers: { "content-type": "application/json" } });
  });
}

const GS_UA = "GreenSideStrokes/1.0 (+https://greensidestrokes.com; golf hole maps)";
// P12 §3 — raw OpenStreetMap golf data around a point, for the ADMIN mapping workspace (never cached, never banked):
// the Overpass mirrors first, then OpenStreetMap's own API. `answered` false = no source could be reached.
async function osmRawFor(lat: number, lng: number): Promise<{ elements: any[] | null; answered: boolean }> {
  const around = (r: number) => `(around:${r},${lat},${lng})`;
  const q = `[out:json][timeout:20];(way["golf"]${around(2500)};relation["golf"]${around(2500)};way["leisure"="golf_course"]${around(2500)};relation["leisure"="golf_course"]${around(2500)};way["natural"="water"]${around(2000)};node["golf"~"^(pin|green|tee)$"]${around(2500)};);out geom;`;
  let answered = false;
  const d: any = await Promise.race([overpassJson(q), new Promise((r) => setTimeout(() => r(null), 20000))]).catch(() => null);
  if (d && Array.isArray(d.elements)) { answered = true; if (d.elements.length) return { elements: d.elements, answered }; }
  for (const half of [1700, 1100]) { const els = await osmMapElements(lat, lng, half).catch(() => null); if (els) { answered = true; if (els.length) return { elements: els, answered }; } }
  return { elements: null, answered };
}
/** A course service that said no (its limit, or our key) is left alone for two minutes, not asked again on every letter typed. */
const searchRest: Record<string, number> = {};
/** OpenStreetMap's name service: at most one request a second from all of GS2 (its rule). null = it did not answer. */
async function osmNames(env: Env, what: "search" | "lookup", p: Record<string, string>): Promise<any[] | null> {
  for (let i = 0; ; i++) { if (!(await rateLimited(env, [{ key: "osm:names", windowMs: 1100, max: 1 }], { required: false })).limited) break; if (i >= 4) return null; await sleep(1150); }
  try { const r = await fetch(`https://nominatim.openstreetmap.org/${what}?${new URLSearchParams({ ...p, format: "jsonv2", addressdetails: "1", "accept-language": "en" })}`, { headers: { "user-agent": GS_UA, accept: "application/json" }, signal: AbortSignal.timeout(9000) }); const j: any = r.ok ? await r.json() : null; return Array.isArray(j) ? j : null; } catch { return null; }
}
/** One course by its map id, as the name service answers for it now: what it is and where, its outline and what its outline says about it.
 *  null = nobody answered, false = no course has this id. */
async function osmPlace(env: Env, id: string, called = ""): Promise<{ hit: OsmHit; outline: any; tags: any } | false | null> {
  const l = await osmNames(env, "lookup", { osm_ids: id.slice(4).toUpperCase(), polygon_geojson: "1", extratags: "1" }); if (!l) return null;
  const named = osmHit(l[0]), hit = named || osmHit(l[0], called); if (!hit || hit.id !== id) return false;
  if (named) try { await (caches as any).default.put(osmPlaceKey(id), Response.json(hit, { headers: { "cache-control": "max-age=604800" } })); } catch { /* asked again later */ }
  return { hit, outline: l[0].geojson, tags: l[0].extratags || {} };
}
const osmPlaceKey = (id: string) => new Request(`https://cache/osmplace/v1/${id}`);
const NO_NAME = "Unnamed course";
/** Every course an administrator has a prepared scorecard for, all states: what came with this version and what was added. Behind the administrators' sign-in only. */
async function preparedCourses(env: Env): Promise<any[]> {
  const l = await Promise.all(Object.keys(STATES).flatMap((st) => (["cards", "auto"] as const).map(async (kind) => withAdded(kind, await shipped(kind, st), ((await (await catalog(env).fetch(`https://do/prepared?kind=${kind}&state=${st}`)).json()) as any).rows))));
  return l.flat().filter((c) => c?.id && c.name);
}
/** What the map says about one course: where it is, its holes and its card. null = nobody answered, false = no course has this id. */
async function osmLook(env: Env, id: string, called = ""): Promise<{ hit: OsmHit; tags: any; card: ReturnType<typeof osmCard>; mapped: number } | false | null> {
  const place = await osmPlace(env, id, called); if (!place) return place;
  const { hit, outline, tags } = place, box = outlineBox(outline), els = box ? await osmHoleWays(box) : []; if (!els) return null;
  const card = osmCard(outline, els, { tags, others: otherCourses(els, id.slice(4)), name: hit.name }); return { hit, tags, card, mapped: card.ok ? card.holes.length : card.mapped };
}
/** The course a golfer picked from the map: the record GS2 already has for it, or a new, unverified one when the map holds the whole card and says so.
 *  Otherwise it still opens, `unconfirmed`: its name, place and the holes known so far. Nothing is kept from that, and why it could not be confirmed
 *  goes to the people who keep the course data. 503 = nobody answered. */
async function osmCourse(env: Env, ctx: ExecutionContext, request: Request, id: string): Promise<Response> {
  const cat = async (p: string, b: any) => { const r = await catalog(env).fetch(`https://do/${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); if (!r.ok) throw new Error("catalog"); return (await r.json()) as any; };
  const ext = id.slice(4), busy = () => Response.json({ error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  const saved = async (cid: string) => { const r = await catalog(env).fetch(`https://do/get?id=${encodeURIComponent(cid)}`), c: any = r.ok ? await r.json().catch(() => null) : null; if (!c || c.sandbox !== false) return busy(); delete c.sandbox; return Response.json({ ...c, id: c.id || cid }, { headers: { "cache-control": "no-store" } }); };
  try {
    const known = await cat("extid", { provider: "osm", id: ext }); if (known.id) return await saved(known.id);
    if (await provOver(env, request)) return busy(); provCount(env, ctx, request);
    const look = await osmLook(env, id); if (look === null) return busy(); if (!look) return Response.json({ error: "not-found" }, { status: 404 });
    const { hit, card, tags } = look;
    if (!card.ok) {
      ctx.waitUntil(cat("mc", { op: "missing", seen: true, why: osmWhy(card, tags), name: hit.name, where: hit.where, lat: hit.lat, lng: hit.lng }).catch(() => {}));
      return Response.json({ id, name: hit.name, where: hit.where, lat: hit.lat, lng: hit.lng, holes: card.holes, tees: [], defaultTee: null, provenance: "osm", verified: false, unconfirmed: card.reason }, { headers: { "cache-control": "no-store" } });
    }
    const w = await cat("upsert", { name: hit.name, where: hit.where, lat: hit.lat, lng: hit.lng, coordSrc: "geometry", holes: card.holes, tees: null, defaultTee: null, ext: { osm: ext }, source: "osm" });
    return w.id ? await saved(w.id) : busy();
  } catch { return busy(); }
}
/** Before a round starts: which course a map id stands for, and whether its card is only the map's. A golfer who scanned the scorecard, or typed every
 *  yardage off it, completes the course: the card is saved under its one record. A card that is only the map's is played, marked, and never saved. */
async function roundMapCourse(env: Env, cfg: any): Promise<{ save: string | null }> {
  const holes: any[] = Array.isArray(cfg.course) ? cfg.course : [], own = holes.length > 0 && (cfg.cardScanned === true || holes.every((h) => Number(h?.yards) > 0));
  let map = cfg.cardFrom === "map", save: string | null = null; delete cfg.cardFrom; delete cfg.osmId;
  const ask = async (p: string, b: any) => { const r = await catalog(env).fetch(`https://do/${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return r.ok ? ((await r.json()) as any) : null; };
  if (OSM_ID.test(String(cfg.courseId || ""))) {
    const id = String(cfg.courseId), known = await ask("extid", { provider: "osm", id: id.slice(4) }).catch(() => null); map = true;
    cfg.courseId = known?.id || null; if (!known?.id) { cfg.osmId = id; if (own && cfg.courseSource !== "custom" && !cfg.teeCategory) save = id; }
  } else if (!own && !map && validCourseId(cfg.courseId)) map = (await ask("compcheck", { courseId: cfg.courseId }).catch(() => null))?.fromMap === true;
  if (map && !own) cfg.cardFrom = "map";
  return { save };
}
/** Every hole in the square, with its line, and every course outline. null = no source answered for all of it. */
async function osmHoleWays({ lat, lng, half }: { lat: number; lng: number; half: number }): Promise<any[] | null> {
  const dy = half / 111320, dx = dy / Math.cos((lat * Math.PI) / 180), body = "data=" + encodeURIComponent(`[out:json][timeout:10][bbox:${[lat - dy, lng - dx, lat + dy, lng + dx].map((v) => v.toFixed(6)).join(",")}];(way["golf"="hole"];way["leisure"="golf_course"];relation["leisure"="golf_course"];);out geom;`);
  const one = async (ep: string) => { const r = await fetch(ep, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", "user-agent": GS_UA }, body, signal: AbortSignal.timeout(9000) }), j: any = r.ok ? await r.json() : null; if (!Array.isArray(j?.elements) || j.remark) throw new Error("no answer"); return j.elements as any[]; };
  return (await Promise.any(OVERPASS_EPS.map(one)).catch(() => null)) || (await osmMapElements(lat, lng, half).catch(() => null));
}
const OVERPASS_EPS = ["https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass-api.de/api/interpreter"];

// Fetch raw OSM data for a box around (lat,lng) from the canonical OSM API and reshape it into the
// element form parseHoleMap expects (ways/relations with inline {lat,lon} geometry). This is the
// reliable fallback when the volunteer Overpass mirrors are down. `half` is the half-box in meters.
async function osmMapElements(lat: number, lng: number, half: number): Promise<any[] | null> {
  const dLat = half / 111320;
  const dLng = half / (111320 * Math.cos((lat * Math.PI) / 180));
  const bbox = `${(lng - dLng).toFixed(5)},${(lat - dLat).toFixed(5)},${(lng + dLng).toFixed(5)},${(lat + dLat).toFixed(5)}`;
  const url = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let data: any;
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { accept: "application/json", "user-agent": GS_UA } });
    if (!r.ok) return null; // 400 = box too dense/large; caller retries smaller
    data = await r.json();
  } catch { return null; } finally { clearTimeout(timer); }
  const els = (data && data.elements) || [];
  const nodes = new Map<number, { lat: number; lon: number }>();
  for (const e of els) if (e.type === "node") nodes.set(e.id, { lat: e.lat, lon: e.lon });
  const wayGeom = new Map<number, { lat: number; lon: number }[]>(), short = new Set<number>(); // short: some of its points were not sent
  const out: any[] = [];
  for (const e of els) {
    if (e.type === "way" && Array.isArray(e.nodes)) {
      const geometry = e.nodes.map((id: number) => nodes.get(id)).filter(Boolean) as { lat: number; lon: number }[];
      wayGeom.set(e.id, geometry); const part = geometry.length < e.nodes.length; if (part) short.add(e.id);
      out.push({ type: "way", id: e.id, geometry, ...(part ? { part } : {}), tags: e.tags || {} });
    }
  }
  // P12R3: greens / tees / pins mapped as single points
  for (const e of els) if (e.type === "node" && e.tags && (e.tags.golf === "pin" || e.tags.golf === "green" || e.tags.golf === "tee")) out.push({ type: "node", id: e.id, lat: e.lat, lon: e.lon, tags: e.tags });
  for (const e of els) {
    if (e.type === "relation" && Array.isArray(e.members)) {
      const members = e.members.map((m: any) => ({ role: m.role, type: m.type, ref: m.ref, geometry: m.type === "way" ? wayGeom.get(m.ref) || [] : [], ...(m.type === "way" && !wayGeom.has(m.ref) ? { away: true } : {}) /* this service sends every way with a point in the square */, ...(short.has(m.ref) && m.type === "way" ? { part: true } : {}) }));
      out.push({ type: "relation", id: e.id, members, tags: e.tags || {} });
    }
  }
  return out;
}
/** One question to one map server at a time, the next only when that one has no whole answer. null = none had. */
async function overpassJson(q: string, ms = 30000): Promise<any | null> {
  for (const ep of OVERPASS_EPS) {
    try {
      const r = await fetch(ep, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "accept": "application/json", "user-agent": GS_UA }, body: "data=" + encodeURIComponent(q), signal: AbortSignal.timeout(ms) });
      if (r.ok) { const j: any = await r.json(); if (Array.isArray(j?.elements) && !j.remark) return j; } // (a remark: it stopped early, so what is there cannot be trusted to be all)
    } catch { /* next mirror */ }
  }
  return null;
}

// P12 round 3 — identifying, loading, validating, banking and stamping a course map all live in ./sharedMap (one path,
// catalog answers only). These are the Worker's bindings for it.
const mapDeps = (env: any, ctx: any, gate?: { over: boolean; count: () => void } | null): MapDeps => ({
  cat: (path, init) => catalog(env).fetch(`https://do/${path}`, init),
  live: (lat, lng, wantHoles, courseName, card, layout, loops, identNs) => holeMapFor(lat, lng, wantHoles, courseName, card, layout, loops, identNs, gate),
  number: (map, card) => numberHolesFromCard(map, card as any[]),
  metric: (map, type) => mapMetric(env, ctx, map, type),
});

// The map PROVIDER negative cache, shared by every caller that is not a golfer waiting on a hole view (clubhouse
// displays, the round-creation warm-up): a course the provider had nothing for is not asked about again for 15 minutes,
// and a provider that could not be reached is not asked again for 2 minutes. The catalog is still read every time, so a
// published or banked map is served at once; a golfer's own hole-map request never reads this memo, so recovery for
// the person on the course is never delayed by it. One entry per catalog identity (course id, plus its layout if any).
const PROV_NEG_TTL_S = { "no-geometry": 900, "provider-unavailable": 120 } as const;
const provNegKey = (ident: { cid: string; layout?: string | null }) => new Request(`https://cache/displaymap/v1/${encodeURIComponent(ident.cid)}${ident.layout ? "/" + encodeURIComponent(ident.layout) : ""}`);
async function provNegRead(ident: { cid: string; layout?: string | null }): Promise<string | null> {
  const j: any = await (caches as any).default.match(provNegKey(ident)).then((r: any) => (r ? r.json() : null)).catch(() => null);
  return j && typeof j.reason === "string" && j.reason in PROV_NEG_TTL_S ? j.reason : null;
}
/** Remember a provider miss from a load that actually asked the provider. Returns the write (for waitUntil) or null. */
function provNegWrite(ident: { cid: string; layout?: string | null }, L: MapLoad, env?: any): Promise<any> | null {
  const reason = L.source !== "saved" && L.map && !L.map.available ? L.map.reason : null;
  if (reason !== "no-geometry" && reason !== "provider-unavailable") return null;
  // GAP3 — TEST ONLY (TEST_MODE=1): the window in seconds, so recovery after an outage can be exercised end to end.
  // Without TEST_MODE the windows are fixed (15 minutes for no geometry, 2 minutes after an outage).
  const t = env && env.TEST_MODE === "1" ? Number(env.DISPLAY_NEG_TTL_S) : NaN;
  const ttl = Number.isFinite(t) && t >= 1 && t <= 900 ? Math.round(t) : PROV_NEG_TTL_S[reason as keyof typeof PROV_NEG_TTL_S];
  return (caches as any).default.put(provNegKey(ident), new Response(JSON.stringify({ reason }), { headers: { "content-type": "application/json", "cache-control": `max-age=${ttl}` } })).catch(() => null);
}
/** MapDeps whose provider call answers from the memo instead of the network. */
const depsWithoutProvider = (deps: MapDeps, reason: string): MapDeps => ({ ...deps, live: async () => Response.json({ available: false, reason }), metric: undefined });

// P12R3 — MAPPING CENTER (./mapCenter.ts). Wherever the server has just computed the facts about a catalog course's map
// (a golfer's hole-map load, the round-creation warm-up, an automatic re-ask after an outage), it files what is wrong
// as a review task for the administrators. Rules kept here:
//  - nothing is filed without a catalog-confirmed, canonical course identity, and never for the sandbox test course:
//    a typed / uncatalogued course creates no task (it only moves the existing daily "nothing mapped there" counter);
//  - it makes no provider request and no catalog read of its own: it reuses the load that just happened;
//  - it never delays the answer: the work starts after the response has been handed back (ctx.waitUntil);
//  - a healthy course with nothing open costs no call at all (`tasks` came back with the map read).
function mcObserve(env: any, ctx: any, ident: IdentAt | null, L: MapLoad, src: "golfer" | "warm" | "system" | "display", wait = false): Promise<any> | null {
  if (!ident || ident.sandbox !== false || !validCourseId(ident.cid) || !L.catalogOk || !L.cardState) return null;
  const renew = src === "golfer" || src === "warm" ? L.renew : undefined;
  const p = (async () => {
    if (!wait) await new Promise((r) => setTimeout(r, 0)); // after the response is on its way
    if (renew && await renewMap(renew).catch(() => false)) return null; // a sound map took its place: nothing about the old one is worth a person's time (the next load reports on the new one)
    const rep = buildReport({ cid: ident.cid, layout: ident.layout || null, src, map: L.map, card: L.card, cardRev: L.cardRev, idKey: L.idKey, cardState: L.cardState, verified: L.verified, resolved: Array.isArray(L.integ?.resolved) ? L.integ.resolved : [], stamp: L.integ?.stamp });
    if (!rep.issues.length && !(L.tasks && L.tasks > 0)) return null;
    return await (await catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "report", report: rep }) })).json();
  })().catch(() => null);
  if (!wait) { try { ctx.waitUntil(p); } catch { /* */ } }
  return p;
}
// A stored automatic map from older shape rules is built again once, never while a golfer waits: a day's rest for the course whatever comes of it.
async function renewMap(r: NonNullable<MapLoad["renew"]>): Promise<boolean> {
  const seen = new Request(`https://cache/maprenew/2/${encodeURIComponent(r.key)}`), c = (caches as any).default; if (await c.match(seen)) return false;
  await c.put(seen, new Response("1", { headers: { "cache-control": "max-age=86400" } })); return r.run();
}
// Ask the map provider again for courses whose last lookup found no source reachable. Bounded and backed off by the
// catalog (`due` hands each outage out at most MC_MAX_RETRY times, with a doubling wait); THIS function is driven by an
// administrator opening the Mapping Center or pressing "Check again" — never by a golfer's request. A golfer's own
// later request for the same course asks the provider anyway: its answer clears the outage, or (still unreachable, and
// the next automatic check due) counts as that check in the catalog (mcApply) — no request is ever added for it.
async function mcRetry(env: any, ctx: any, limit: number, taskId = 0, by = ""): Promise<any[]> {
  const d: any = await (await catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "due", limit, id: taskId || undefined, by }) })).json().catch(() => null);
  const out: any[] = []; if (d && d.cooldown) (out as any).cooldown = true;
  for (const t of (d && Array.isArray(d.due) ? d.due : [])) {
    const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(t.cid)}`)).json().catch(() => null);
    if (!rec || !rec.found || rec.lat == null || rec.lng == null) { out.push({ id: t.id, result: "no-location" }); continue; }
    const ident = await mapIdentFor(env, Number(rec.lat), Number(rec.lng), t.cid, t.layout);
    if (!ident) { out.push({ id: t.id, result: "no-identity" }); continue; }
    const L = await loadCourseMap(mapDeps(env, ctx), { lat: Number(rec.lat), lng: Number(rec.lng), wantHoles: 0, course: null, ident });
    const r = await mcObserve(env, ctx, ident, L, "system", true);
    out.push({ id: t.id, result: L.map && L.map.available ? "map" : L.map && L.map.reason === "provider-unavailable" ? "still-unavailable" : L.map && L.map.reason === "no-geometry" ? "no-geometry" : "unknown", filed: r });
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// LGCID — great-circle distance (m), for checking an admin-picked earlier map is at this course.
function haversineMeters(la1: number, ln1: number, la2: number, ln2: number): number { const R = 6371000, t = Math.PI / 180, dLa = (la2 - la1) * t, dLn = (ln2 - ln1) * t; const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * t) * Math.cos(la2 * t) * Math.sin(dLn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(a)); }

// WS-CID / P12 round 3 — a course identity is the CATALOG's answer or nothing (see resolveIdent): canonical id through
// merges, the catalog's own name, coordinate, hole count and scorecard revision. A malformed or failed catalog answer
// is "no identity".
// GAP3 — an event's public branding for displays, registration pages and the spectator page: the title banner and the
// leaderboard sponsor of its round (already public through GET /api/round/<code>/sponsors, validated on read). Hole
// sponsors are not sent to those surfaces. null = nothing set.
async function roundBrand(env: any, code: string): Promise<{ title: string; banner: { name: string; img: string } | null } | null> {
  try {
    const d: any = await (await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(code).toUpperCase())).fetch("https://do/getsponsors")).json();
    const title = typeof d?.title === "string" ? d.title : "";
    const banner = d?.banner && (d.banner.name || d.banner.img) ? { name: String(d.banner.name || ""), img: String(d.banner.img || "") } : null;
    return title || banner ? { title, banner } : null;
  } catch { return null; }
}
const mapIdentFor = async (env: any, lat: number, lng: number, courseId: unknown, layout: unknown, courseName?: string | null): Promise<IdentAt | null> => {
  const cat = (path: string, init?: any) => catalog(env).fetch(`https://do/${path}`, init);
  if (OSM_ID.test(String(courseId || ""))) courseId = await cat("extid", { method: "POST", body: JSON.stringify({ provider: "osm", id: String(courseId).slice(4) }) }).then(async (r: any) => (r.ok ? (await r.json())?.id : null)).catch(() => null);
  return resolveIdent(cat, lat, lng, courseId, layout, courseName);
};
/** A course picked on the map that GS2 has no record of yet: which ground its holes are on is known from the map itself (its name, at its place), so the
 *  same identity evidence as a saved course applies to this one answer. Nothing is kept from it. */
const osmIdKey = (courseId: unknown, ident: IdentAt | null, name: string | null, lat: number, lng: number): string | null => (!ident && OSM_ID.test(String(courseId || "")) ? identityKey(name, lat, lng) : null);
// P12 §3 — provider health for the admin dashboard: one daily counter per LIVE OpenStreetMap lookup outcome (a saved
// map costs nothing and is not counted). Fire-and-forget; a failed counter never affects the golfer.
function mapMetric(env: any, ctx: any, map: any, type?: string) {
  const t = type || (map && map.available ? "map_ok" : map && map.reason === "provider-unavailable" ? "map_unavail" : "map_none");
  try { ctx.waitUntil(catalog(env).fetch("https://do/bump", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: t }) }).catch(() => {})); } catch { /* */ }
}
// A short signature of built hole geometry (numbers + every centerline point to ~1 m): the version a preview is bound to.
function osmSig(holes: any[]): string {
  let h = 2166136261 >>> 0; const eat = (n: number) => { h ^= n & 0xffff; h = Math.imul(h, 16777619) >>> 0; h ^= (n >>> 16) & 0xffff; h = Math.imul(h, 16777619) >>> 0; };
  for (const x of holes || []) { eat(Number(x.ref) || 0); for (const p of x.line || []) { eat(Math.round(p[0] * 1e5)); eat(Math.round(p[1] * 1e5)); } }
  return `${(holes || []).length}-${h.toString(16)}`;
}

// Resolve a course to coordinates, returning debug on failure so we can see what OSM returned.
// Polite to Nominatim (~1 req/sec), keeps only golf_course results.
// FINAL §J — a miss is remembered BRIEFLY (never as a location): a course the providers answered for and did not
// find is not asked about again for an hour; a lookup that hit a provider failure is not retried for five minutes.
// Before, every round start at such a course and every phone opening such a round repeated the whole lookup
// (several provider requests and seconds of waiting each time). A found location is cached exactly as before.
const GEO_MISS_TTL_S = 3600, GEO_OUTAGE_TTL_S = 300;
async function geocodeWithDebug(env: any, name: string, where: string, opt?: { fresh?: boolean; noProvider?: boolean; onProvider?: () => void }): Promise<{ coords: { lat: number; lng: number } | null; debug: any }> {
  if (!name) return { coords: null, debug: { reason: "no-name" } };
  // Private clubs that public geocoders can't resolve by name. Matched on a distinctive
  // lowercased phrase in the course name; checked before any network lookup.
  const KNOWN: { needle: string; lat: number; lng: number }[] = [
    { needle: "merrill hills", lat: 42.9838, lng: -88.2923 },
  ];
  const nlow = name.toLowerCase();
  for (const k of KNOWN) {
    if (nlow.includes(k.needle)) return { coords: { lat: k.lat, lng: k.lng }, debug: { hit: "known:" + k.needle } };
  }
  const w = (where || "").trim();
  const UA = "GreenSideStrokes/1.0 (+https://greensidestrokes.com; golf hole maps)";
  const cacheKey = `https://cache/geo/v5/${encodeURIComponent((name + "|" + w).toLowerCase())}`;
  const cache = (caches as any).default;
  try { const hit = await cache.match(cacheKey); if (hit) { const j: any = await hit.json(); if (j && j.lat != null) return { coords: { lat: j.lat, lng: j.lng }, debug: { cached: true } }; if (j && j.miss && !opt?.fresh) return { coords: null, debug: { cached: true, miss: j.miss } }; } } catch { /* */ }
  if (opt?.noProvider) return { coords: null, debug: { throttled: true } }; // GAP-4f: over the provider budget — nothing asked, nothing memoized
  opt?.onProvider?.();
  let outage = false; // a provider failed to answer (as opposed to answering "nothing by that name")

  const cleaned = name.replace(/\s+[-—/|]\s+/g, " ").trim();
  const parts = name.split(/\s+[-—/|]\s+/).map((s) => s.trim()).filter(Boolean);
  const sub = parts.length > 1 ? parts[parts.length - 1] : null;
  const cands: string[] = [];
  const add = (s: string) => { const t = (s || "").trim(); if (t && !cands.includes(t)) cands.push(t); };
  add(cleaned + (w ? " " + w : ""));
  if (sub) add(sub + (w ? " " + w : ""));
  // P11 — the alias form ("legend brandybrook") finds a provider listing spelled differently ("The Legend At ...").
  { const ak = courseAliasKey(cleaned); if (ak && ak !== cleaned.toLowerCase()) add(ak + (w ? " " + w : "")); }
  add(cleaned);
  const candidates = cands.slice(0, 4);

  const debug: any = { tried: [] };
  for (const q of candidates) {
    if (env.GOLF_API_KEY) {
      try {
        const res = await fetch(`${GOLF_API}/search?search_query=${encodeURIComponent(q)}`, { headers: { Authorization: `Key ${env.GOLF_API_KEY}` } });
        if (!res.ok) outage = true;
        if (res.ok) {
          const loc = (((await res.json()) as any).courses || [])[0]?.location || {};
          if (loc.latitude != null && loc.longitude != null) {
            const coords = { lat: loc.latitude, lng: loc.longitude };
            try { await cache.put(cacheKey, Response.json({ ...coords }, { headers: { "cache-control": "max-age=2592000" } })); } catch { /* */ }
            return { coords, debug: { ...debug, hit: "golfapi:" + q } };
          }
        }
      } catch { outage = true; }
    }
    await sleep(1100); // honour Nominatim's ~1 req/sec policy
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`, { headers: { "user-agent": UA, "accept": "application/json" } });
      if (!res.ok) { outage = true; debug.tried.push({ q, status: res.status }); continue; }
      const arr = (((await res.json()) as any) || []) as any[];
      debug.tried.push({ q, n: arr.length, types: arr.slice(0, 3).map((h) => (h.class || h.category) + "/" + h.type) });
      const golf = arr.find((h) => (h.class === "leisure" || h.category === "leisure") && h.type === "golf_course");
      if (golf) {
        const la = parseFloat(golf.lat), ln = parseFloat(golf.lon);
        if (isFinite(la) && isFinite(ln)) {
          const coords = { lat: la, lng: ln };
          try { await cache.put(cacheKey, Response.json({ ...coords }, { headers: { "cache-control": "max-age=2592000" } })); } catch { /* */ }
          return { coords, debug: { ...debug, hit: "osm:" + q } };
        }
      }
    } catch { outage = true; debug.tried.push({ q, status: "fetch-failed" }); }
  }

  // Final fallback: Nominatim text search can't see this course, but its geometry is in OSM.
  // Find the town centre, then ask Overpass directly for a golf_course named like this nearby.
  if (w) {
    await sleep(1100);
    let clat = NaN, clng = NaN;
    try {
      const cr = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(w)}`, { headers: { "user-agent": GS_UA, "accept": "application/json" } });
      if (cr.ok) { const a = (((await cr.json()) as any) || [])[0]; if (a) { clat = parseFloat(a.lat); clng = parseFloat(a.lon); } } else outage = true;
    } catch { outage = true; }
    if (isFinite(clat) && isFinite(clng)) {
      // Pull every golf course near the town and match by distinctive word overlap with the
      // catalog name — robust to "The Legend at X" vs "The Legends at X" style differences.
      const oq = `[out:json][timeout:25];(way["leisure"="golf_course"](around:18000,${clat},${clng});relation["leisure"="golf_course"](around:18000,${clat},${clng}););out center tags;`;
      const od = await overpassJson(oq);
      if (!od) outage = true;
      const els: any[] = (od && od.elements) || [];
      const stop = new Set(["the", "of", "at", "and", "a", "golf", "course", "courses", "club", "country", "links", "national", "resort", "gc", "cc"]);
      const toks = (s: string) => (s || "").toLowerCase().split(/[^a-z0-9]+/).filter((x) => x && !stop.has(x));
      const want = toks(cleaned);
      const near = els.map((e) => { const c = e.center || (e.lat != null ? { lat: e.lat, lon: e.lon } : null); return c ? { name: (e.tags && e.tags.name) || "", c } : null; }).filter(Boolean) as any[];
      let best: any = null, bestScore = 0, bestLen = 0;
      for (const co of near) {
        const have = new Set(toks(co.name));
        const shared = want.filter((t) => have.has(t));
        const len = shared.reduce((m, t) => Math.max(m, t.length), 0);
        if (shared.length > bestScore || (shared.length === bestScore && len > bestLen)) { bestScore = shared.length; bestLen = len; best = co; }
      }
      const good = best && (bestScore >= 2 || bestLen >= 6); // need 2 shared words, or one distinctive one
      debug.overpass = { town: [+clat.toFixed(3), +clng.toFixed(3)], nearby: near.map((n) => n.name).filter(Boolean).slice(0, 8), pick: good ? best.name : null };
      if (good && isFinite(best.c.lat) && isFinite(best.c.lon)) {
        const coords = { lat: best.c.lat, lng: best.c.lon };
        try { await cache.put(cacheKey, Response.json({ ...coords }, { headers: { "cache-control": "max-age=2592000" } })); } catch { /* */ }
        return { coords, debug: { ...debug, hit: "overpass-match" } };
      }
    } else debug.overpass = { town: "not-found" };
  }
  try { await cache.put(cacheKey, Response.json({ miss: outage ? "outage" : "not-found" }, { headers: { "cache-control": `max-age=${outage ? GEO_OUTAGE_TTL_S : GEO_MISS_TTL_S}` } })); } catch { /* */ }
  return { coords: null, debug };
}

async function geocodeCourse(env: any, name: string, where: string): Promise<{ lat: number; lng: number } | null> {
  return (await geocodeWithDebug(env, name, where)).coords;
}

// Convert a Course Mapper export (tee + green front/center/back points per hole) into the same
// hole-map shape the round renders from OSM. Lets a hand-mapped course serve a real map/yardages
// with zero dependence on Overpass. Pure function — no network, no env.
function mapperToHoleMap(exp: any): any {
  const out: any[] = [];
  const holesIn = Array.isArray(exp && exp.holes) ? exp.holes : [];
  const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (const h of holesIn) {
    const g = h.green || {};
    const front = g.front || null, back = g.back || null;
    let center = g.center || null;
    if (!center && front && back) center = mid(front, back);
    const c = center || front || back;
    if (!c) continue; // nothing mapped for this hole — skip it
    const tee = h.tee || null;
    const mPerLat = 110540, mPerLng = 111320 * Math.cos((c[0] * Math.PI) / 180);
    const toLL = (nm: number, em: number) => [c[0] + nm / mPerLat, c[1] + em / mPerLng];
    const ydsOf = (a: number[], b: number[]) => { const n = (b[0] - a[0]) * mPerLat, e = (b[1] - a[1]) * mPerLng; return Math.round(Math.hypot(n, e) * 1.09361); };
    let ring: number[][];
    if (front && back) {
      const axN = (back[0] - front[0]) * mPerLat, axE = (back[1] - front[1]) * mPerLng;
      const L = Math.hypot(axN, axE) || 12;
      const pN = -axE / L, pE = axN / L, hw = Math.max(6, Math.min(14, L * 0.28));
      ring = [front, toLL(pN * hw, pE * hw), back, toLL(-pN * hw, -pE * hw)];
    } else {
      const r = 11; ring = [toLL(r, 0), toLL(0, r), toLL(-r, 0), toLL(0, -r)];
    }
    const teePt = tee || front || c;
    out.push({
      ref: Number(h.hole), par: h.par != null ? Number(h.par) : null,
      line: [teePt, c], tee: teePt, green: ring, greenC: c,
      fairways: [], rough: [], tees: [], hazards: [],
      teeToGreenYds: tee ? ydsOf(tee, c) : (Number(h.yards) || 0),
    });
  }
  return { available: out.length > 0, holes: out, counts: { found: out.length, greens: out.length, bunkers: 0, water: 0 }, source: "mapped" };
}

// Build one hole in the standard map shape from a crowd-captured green center (+ optional tee).
// Coordinates are [lat, lng], matching mapperToHoleMap.
// Build a crowd hole from whichever endpoints were confirmed (tee, green, or both). The derived layout
// (reference line, synthetic green patch, straight-line yardage) comes from the shared geometry helper.
function buildCrowdHole(ref: number, par: number | null, greenC: number[] | null, tee: number[] | null): any {
  return deriveGeom({ ref, par, tee: tee || null, greenC: greenC || null, fairways: [], rough: [], tees: [], hazards: [] });
}

function simplifyCourse(c: any) {
  const loc = c.location || {};
  const name = courseName(c.club_name, c.course_name);
  return { id: c.id, name, where: [loc.city, loc.state].filter(Boolean).join(", "), lat: loc.latitude ?? null, lng: loc.longitude ?? null, saved: false };
}

/** GAP-4f — the cached answer if there is one; never asks a provider. */
async function cachedOnly(cacheUrl: string): Promise<Response | null> { try { return (await (caches as any).default.match(new Request(cacheUrl))) || null; } catch { return null; } }
async function cachedJson(cacheUrl: string, ttl: number, produce: () => Promise<Response>): Promise<Response> {
  const cache = (caches as any).default;
  const key = new Request(cacheUrl);
  const hit = await cache.match(key);
  if (hit) return hit;
  const fresh = await produce();
  if (fresh.ok) { const c = fresh.clone(); c.headers.set("Cache-Control", `max-age=${Math.min(ttl, Number(fresh.headers.get("x-keep")) || ttl)}`); await cache.put(key, c); }
  return fresh;
}

// Pull JSON out of an AI text response that may include prose or code fences.
function extractJson(text: string): any {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try { return JSON.parse(body.slice(start, end + 1)); } catch { return null; }
}

// ---- OpenStreetMap hole-map parsing (vector hole diagrams + distances) ----
function hmHav(a: number[], b: number[]): number { // meters between [lat,lng]
  const R = 6371000, toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR, dLng = (b[1] - a[1]) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
function hmRing(geom: any[]): number[][] { return geom.map((g) => [g.lat, g.lon]); }
function hmCentroid(geom: any[]): number[] { let la = 0, lo = 0; geom.forEach((g) => { la += g.lat; lo += g.lon; }); return [la / geom.length, lo / geom.length]; }
const ringMean = (r: number[][]): number[] => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const WATER_BY_M = 32; // metres from the line of play to the shore: the 35 yards either side that the caddie looks at (REACH_W)
/** Far larger than the hole it lies on: its shore, not its middle, says whether it is on this hole. */
const isVast = (r: number[][], line: number[][]) => r.length > 380 || r.some((p) => hmHav(p, line[0]) > 1000);
/** One mapped feature as whole shapes. A large one is mapped as a relation: many pieces of shore that are joined end to end here, and islands that are cut
 *  out. Only a ring that closes in its own first point is a shape (the joiner says so, never a tolerance): any other piece is `open`, and closed with a
 *  straight line it would be a lake that is not there. `part`: the map service left some of it out (a member without its points), which is no mistake
 *  in the map. */
function wholeShapes(e: any): Whole[] {
  const all = (m: any) => Array.isArray(m.geometry) && m.geometry.length >= 2 && !m.part && m.geometry.every(Boolean), pts = (m: any) => hmRing((m.geometry || []).filter(Boolean));
  if (e.type === "way") { const poly = pts(e); return poly.length < 2 ? [] : !all(e) ? [{ poly, open: true, part: true }] : [closedRing(poly) ? { poly } : { poly, open: true }]; }
  if (e.type !== "relation" || !Array.isArray(e.members)) return [];
  const mem = e.members.filter((m: any) => m.type == null || m.type === "way"), outer = mem.filter((m: any) => m.role === "outer" || !m.role), inner = mem.filter((m: any) => m.role === "inner");
  const join = (l: any[]) => hmStitch(l.map(pts), 2), part = !outer.every(all), isles = join(inner), cut = !inner.every(all); // (a piece that came with some of its points still says where it lies)
  return join(outer).map((x): Whole => { if (!x.closed) return { poly: x.ring, open: true, ...(part ? { part } : {}) };
    const mine = isles.filter((r) => hmInside(r.ring[0], x.ring)), holes = mine.filter((r) => r.closed).map((r) => r.ring), loose = mine.filter((r) => !r.closed).map((r) => r.ring);
    return { poly: x.ring, ...(holes.length ? { holes } : {}), ...(cut ? { part: true } : loose.length ? { loose } : {}) }; });
}
function hmYds(m: number): number { return Math.round(m * 1.09361); }

// ---- Number unlabeled OSM holes from the scorecard (no guessing) ----
// Signals: physical routing (a hole's green sits beside the next hole's tee) gives the ORDER; the
// scorecard's par sequence + yardages pin that order to actual numbers. Only forced assignments are
// committed; anything ambiguous is left null (for a tap later). Straight-line tee→green (what OSM
// gives) is <= the card's playing yardage, so the length window is asymmetric.
function hmLenOk(len: number, yards: number, par: number): boolean {
  const lo = par <= 3 ? 30 : par === 4 ? 70 : 90, hi = 35;
  return len >= yards - lo && len <= yards + hi;
}
function hmFits(h: any, c: any): boolean { return (h.par == null || h.par === c.par) && hmLenOk(h.len, c.yards, c.par); }
function hmRouteChains(osm: any[], dist: (a: number[], b: number[]) => number, thresh: number): number[][] {
  const n = osm.length, next = new Array(n).fill(-1), prev = new Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    if (!osm[i].greenC) continue;
    let bj = -1, bd = Infinity;
    for (let j = 0; j < n; j++) { if (j === i || !osm[j].teeC) continue; const d = dist(osm[i].greenC, osm[j].teeC); if (d < bd) { bd = d; bj = j; } }
    if (bj >= 0 && bd <= thresh) next[i] = bj;
  }
  for (let i = 0; i < n; i++) if (next[i] >= 0) prev[next[i]] = i;
  const chains: number[][] = [], used = new Set<number>();
  for (let s = 0; s < n; s++) {
    if (prev[s] !== -1 || used.has(s)) continue;
    const chain: number[] = []; let c = s, guard = 0;
    while (c !== -1 && !used.has(c) && guard++ < n + 1) { chain.push(c); used.add(c); c = next[c]; }
    chains.push(chain);
  }
  for (let i = 0; i < n; i++) if (!used.has(i)) { chains.push([i]); used.add(i); }
  return chains;
}
function matchHoleNumbers(osm: any[], card: any[], dist: (a: number[], b: number[]) => number, thresh = 80): { refs: (number | null)[]; newlyNumbered: number } {
  const refs: (number | null)[] = osm.map((h) => (Number.isFinite(h.ref) && h.ref >= 1 ? h.ref : null));
  const taken = new Set<number>(refs.filter((r): r is number => r != null));
  for (const chain of hmRouteChains(osm, dist, thresh)) {
    const offsets: number[] = [];
    for (let off = 0; off + chain.length <= card.length; off++) {
      let good = true;
      for (let k = 0; k < chain.length; k++) {
        const slot = card[off + k], known = refs[chain[k]];
        if (known != null) { if (slot.num !== known) { good = false; break; } }
        else if (taken.has(slot.num) || !hmFits(osm[chain[k]], slot)) { good = false; break; }
      }
      if (good) offsets.push(off);
    }
    if (offsets.length === 1) { const off = offsets[0]; chain.forEach((i, k) => { if (refs[i] == null) { refs[i] = card[off + k].num; taken.add(card[off + k].num); } }); }
  }
  let progress = true;
  while (progress) {
    progress = false;
    const openIdx = refs.map((r, i) => (r == null ? i : -1)).filter((i) => i >= 0);
    const candsOf = (i: number) => card.filter((c) => !taken.has(c.num) && hmFits(osm[i], c)).map((c) => c.num);
    for (const c of card) { if (taken.has(c.num)) continue; const hs = openIdx.filter((i) => refs[i] == null && candsOf(i).includes(c.num)); if (hs.length === 1) { refs[hs[0]] = c.num; taken.add(c.num); progress = true; } }
    if (progress) continue;
    for (const i of openIdx) { if (refs[i] != null) continue; const cs = candsOf(i); if (cs.length === 1) { refs[i] = cs[0]; taken.add(cs[0]); progress = true; } }
  }
  return { refs, newlyNumbered: refs.filter((r, i) => r != null && osm[i].ref == null).length };
}
// Apply the scorecard numbering to an OSM hole map in place. Returns how many holes were newly numbered.
function numberHolesFromCard(map: any, card: any[]): number {
  if (!map || !Array.isArray(map.holes) || !Array.isArray(card)) return 0;
  const cardClean = card.filter((c: any) => Number.isFinite(c.num) && Number.isFinite(c.par) && Number.isFinite(c.yards) && c.yards > 0).map((c: any) => ({ num: c.num, par: c.par, yards: c.yards }));
  if (cardClean.length < 3) return 0;
  // GAP1(c) — the whole numbering is judged first: accepted only on a decisive margin (see inferNumbering). When it is
  // not decisive NOTHING is numbered — the holes stay unnumbered, their guidance stays withheld and the Mapping Center
  // task carries the measured margin. (The older rule committed "forced" single holes with no margin; it now runs only
  // when the card cannot be used for the whole-course test at all.)
  const openN = map.holes.filter((h: any) => !Number.isFinite(h.ref)).length;
  if (openN) {
    let inf: any = null;
    try { inf = inferNumbering(map.holes.map((h: any) => { const m = measureHole(h); return { tee: Array.isArray(h.tee) ? h.tee : null, green: Array.isArray(h.greenC) ? h.greenC : null, len: m.lineYds ?? m.straightYds ?? (Number.isFinite(h.teeToGreenYds) ? h.teeToGreenYds : null), par: Number.isFinite(h.par) ? h.par : null, ref: Number.isFinite(h.ref) ? h.ref : null }; }), cardClean); } catch { inf = null; }
    if (inf) {
      map.numbering = { by: inf.decisive ? "card" : "withheld", holes: openN, margin: inf.margin, need: inf.need, meanFit: inf.meanFit, ...(inf.why ? { why: inf.why } : {}) };
      if (!inf.decisive) return 0;
      map.holes.forEach((h: any, i: number) => { if (!Number.isFinite(h.ref) && inf.refs[i] != null) h.ref = inf.refs[i]; });
      map.holes.sort((a: any, b: any) => (a.ref || 99) - (b.ref || 99));
      return openN;
    }
  }
  const osm = map.holes.map((h: any) => ({ teeC: Array.isArray(h.tee) ? h.tee : null, greenC: Array.isArray(h.greenC) ? h.greenC : null, par: Number.isFinite(h.par) ? h.par : null, len: Number.isFinite(h.teeToGreenYds) ? h.teeToGreenYds : 0, ref: Number.isFinite(h.ref) ? h.ref : null }));
  const { refs, newlyNumbered } = matchHoleNumbers(osm, cardClean, (a, b) => hmYds(hmHav(a, b)), 80);
  if (newlyNumbered > 0) map.holes.forEach((h: any, i: number) => { if (!Number.isFinite(h.ref) && refs[i] != null) h.ref = refs[i]; });
  return newlyNumbered;
}
// Ray-casting point-in-polygon. pt and ring vertices are [lat,lng]; treat lng as x, lat as y.
function hmInside(pt: number[], ring: number[][]): boolean {
  const x = pt[1], y = pt[0];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][1], yi = ring[i][0], xj = ring[j][1], yj = ring[j][0];
    if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
// Local meters relative to origin o (equirectangular): returns [east, north].
function hmLocal(o: number[], p: number[]): number[] {
  return [(p[1] - o[1]) * 111320 * Math.cos((o[0] * Math.PI) / 180), (p[0] - o[0]) * 110540];
}
// Perpendicular distance (m) from point c to segment a-b.
function hmSegDist(c: number[], a: number[], b: number[]): number {
  const A = hmLocal(a, a), B = hmLocal(a, b), C = hmLocal(a, c);
  const dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy || 1;
  let t = ((C[0] - A[0]) * dx + (C[1] - A[1]) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  const px = A[0] + t * dx, py = A[1] + t * dy;
  return Math.hypot(C[0] - px, C[1] - py);
}
// Min perpendicular distance (m) from c to a polyline's segments.
function hmPerpToPath(c: number[], line: number[][]): number {
  let m = 1e12;
  for (let i = 0; i + 1 < line.length; i++) m = Math.min(m, hmSegDist(c, line[i], line[i + 1]));
  return m;
}
// Signed along-track distance (m) of c from the tee toward the green (negative = behind tee).
function hmAlong(c: number[], tee: number[], gEnd: number[]): number {
  const G = hmLocal(tee, gEnd), C = hmLocal(tee, c);
  const L = Math.hypot(G[0], G[1]) || 1;
  return (C[0] * G[0] + C[1] * G[1]) / L;
}

function parseHoleMap(data: any, qLat: number, qLng: number, wantHoles: number, nameHint?: string | null, card?: CardHole[] | null, opt?: { pick?: number; pickOsm?: string; list?: boolean; layout?: string | null; group?: string | null; loopMap?: Record<string, { loop: string; start?: number[] | null }> | null }): any {
  const els = (data && data.elements) || [];
  const ways = els.filter((e: any) => e.type === "way" && Array.isArray(e.geometry) && e.geometry.length);
  const g = (v: string) => ways.filter((w: any) => w.tags && w.tags.golf === v);
  let holeWays = g("hole").filter((w: any) => w.geometry.length >= 2);
  const area = (v: string) => g(v).map((w: any) => ({ poly: hmRing(w.geometry), c: hmCentroid(w.geometry) })), whole = (x: any) => closedRing(x.poly);
  let greens = area("green").filter(whole);
  // Collect a golf-tagged area from both plain ways and relation outers (fairway/rough are often multipolygons).
  const unfinished: number[][][] = []; // shapes the map service sent only in part
  let partial = !!(data && data.remark); // (the service itself says that it stopped early); also a relation with an outer piece that never came
  const gatherArea = (tag: string) => {
    const out: any[] = [];
    els.forEach((e: any) => {
      if (!e.tags || e.tags.golf !== tag) return;
      if (lostOuter(e)) partial = true;
      for (const x of wholeShapes(e)) { if (x.part) unfinished.push(x.poly); if (!x.open) out.push({ poly: x.poly, c: ringMean(x.poly), ...(x.holes ? { holes: x.holes } : {}) }); } // (fairway and rough are drawn faintly: a piece that never closes is simply not drawn)
    });
    // (an outer way that carries the tag itself as well: one shape, the one that knows its islands)
    const at = new Map<string, any>(); for (const x of out as any[]) { const k = `${x.poly.length}/${x.c[0].toFixed(6)}/${x.c[1].toFixed(6)}`, y = at.get(k); if (!y || (x.holes && !y.holes)) at.set(k, x); }
    return [...at.values()];
  };
  let fairways = gatherArea("fairway");
  let rough = gatherArea("rough");
  let tees = area("tee").filter(whole);
  // P12R3: greens / pins / tees mapped as single points (no outline) still say where the green or the tee is.
  const nodePts = (v: string[]) => els.filter((e: any) => e.type === "node" && e.tags && v.includes(e.tags.golf) && Number.isFinite(e.lat) && Number.isFinite(e.lon)).map((e: any) => ({ c: [e.lat, e.lon] as number[] }));
  // (a green or tee outline that never closes is no outline, but it does say where the green or the tee is)
  const place = (v: string) => area(v).filter((x: any) => !whole(x)).map((x: any) => ({ c: x.c })), greenPts = [...nodePts(["pin", "green"]), ...place("green")], teePts = [...nodePts(["tee"]), ...place("tee")];
  let bunkers = gatherArea("bunker").map((x: any) => ({ ...x, kind: "bunker" })); // (sand around islands of grass is mapped as a relation, like a lake)
  // Water: golf-tagged hazards AND plain lakes/ponds (often mapped only as natural=water, with no
  // golf tag), from both ways and relation outers (large ponds are frequently multipolygons).
  const gatherWater = () => {
    const out: any[] = [];
    els.forEach((e: any) => {
      const t = e.tags || {};
      if (!(t.golf === "water_hazard" || t.golf === "lateral_water_hazard" || t.natural === "water" || t.water || t.landuse === "reservoir")) return;
      const golf = t.golf === "water_hazard" || t.golf === "lateral_water_hazard";
      if (lostOuter(e)) partial = true;
      for (const x of wholeShapes(e)) out.push({ ...x, c: ringMean(x.poly), kind: "water", golf });
    });
    return out;
  };
  let water = gatherWater();

  // Course boundaries (to isolate ONE course when several are nearby). Ways + relation outers.
  // P12R3 — a boundary is a closed way OR a relation (type=multipolygon/boundary/site); a relation's outer members are
  // stitched into rings (hmStitch), its inner members are holes cut out of the course (a housing estate, a road loop),
  // and every ring of one relation is the SAME course.
  const boundaries: number[][][] = [];
  const bName = new Map<number[][], string>(); // WS-G: boundary -> OSM name (course identity at a facility)
  const bId = new Map<number[][], string>();   // P12R §5: boundary -> its OpenStreetMap id ("w123" / "r45.678"), stable across responses
  const bInner = new Map<number[][], number[][][]>(); // ring -> the inner rings cut out of it
  const bRel = new Map<number[][], string>();  // ring -> relation id (rings of one relation are one course)
  let openBoundaries = 0, stitched = 0;
  // A closed way that is tagged a course AND is an outer member of a course relation is that relation's ring, not a
  // second course on the same ground — unless it carries a name of its own (a named course inside a larger club).
  const relOuter = new Map<any, string>();
  els.forEach((e: any) => { if (e.type === "relation" && e.tags && e.tags.leisure === "golf_course" && Array.isArray(e.members)) e.members.forEach((m: any) => { if (m.ref != null && (m.role === "outer" || !m.role)) relOuter.set(m.ref, String(e.tags.name || "")); }); });
  els.forEach((e: any) => {
    if (!e.tags || e.tags.leisure !== "golf_course") return;
    const nm = String(e.tags.name || "");
    if (e.type === "way" && e.id != null && relOuter.has(e.id) && (!nm || nm === relOuter.get(e.id))) return;
    if (e.type === "way" && Array.isArray(e.geometry) && e.geometry.length >= 4) { const r = hmRing(e.geometry); boundaries.push(r); if (nm) bName.set(r, nm); bId.set(r, `w${e.id}`); }
    else if (e.type === "relation" && Array.isArray(e.members)) {
      if (lostOuter(e)) partial = true; // (holes may lie in the piece that is missing)
      const mem = e.members.filter((m: any) => Array.isArray(m.geometry) && m.geometry.length >= 2 && (m.type == null || m.type === "way"));
      const outerM = mem.filter((m: any) => m.role === "outer" || !m.role), innerM = mem.filter((m: any) => m.role === "inner");
      const inners = hmStitch(innerM.map((m: any) => hmRing(m.geometry))).filter((x) => x.closed).map((x) => x.ring);
      // a member that is a ring on its own keeps its historical id ("r<relation>.<way>"); a stitched ring is "r<relation>.s<k>"
      const whole = outerM.filter((m: any) => m.geometry.length >= 4 && m.geometry[0].lat === m.geometry[m.geometry.length - 1].lat && m.geometry[0].lon === m.geometry[m.geometry.length - 1].lon);
      const parts = outerM.filter((m: any) => !whole.includes(m));
      const rings: { ring: number[][]; id: string }[] = whole.map((m: any) => ({ ring: hmRing(m.geometry), id: `r${e.id}${m.ref != null ? `.${m.ref}` : ""}` }));
      hmStitch(parts.map((m: any) => hmRing(m.geometry))).forEach((x, k) => { if (!x.closed) openBoundaries++; if (x.n > 1) stitched++; if (x.ring.length >= 4) rings.push({ ring: x.ring, id: `r${e.id}.s${k}` }); });
      for (const x of rings) { boundaries.push(x.ring); if (nm) bName.set(x.ring, nm); bId.set(x.ring, x.id); bRel.set(x.ring, `r${e.id}`);
        const mine = inners.filter((ir) => hmInside(ir[0], x.ring)); if (mine.length) bInner.set(x.ring, mine); }
    }
  });
  const inBoundary = (pt: number[], r: number[][]) => hmInside(pt, r) && !(bInner.get(r) || []).some((ir) => hmInside(pt, ir));

  // Pick the course for THIS round. Several courses can share one clubhouse, so prefer the one
  // whose hole count matches the round's, then the biggest/nearest.
  const q = [qLat, qLng];
  const teeOf = (w: any) => [w.geometry[0].lat, w.geometry[0].lon];
  const endOf = (w: any) => [w.geometry[w.geometry.length - 1].lat, w.geometry[w.geometry.length - 1].lon];
  const ringArea = (ring: number[][]) => { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][1] * ring[i][0] - ring[i][1] * ring[j][0]; return Math.abs(a / 2); };
  // Each hole belongs to the SMALLEST boundary containing its tee (handles a small course nested in a big one).
  // P12R3: one ring can be a member of two relations (a pitch-and-putt that is also an outer of the club's relation);
  // the tie goes to the relation covering less ground — the more specific course.
  const relArea = new Map<string, number>(); for (const r of boundaries) { const k = bRel.get(r); if (k) relArea.set(k, (relArea.get(k) || 0) + ringArea(r)); }
  const totalOf = (r: number[][]) => { const k = bRel.get(r); return k ? (relArea.get(k) as number) : ringArea(r); };
  const ownerOf = (w: any) => { let best: number[][] | null = null, ba = Infinity; for (const r of boundaries) { if (inBoundary(teeOf(w), r)) { const a = ringArea(r); if (a < ba * 0.999 || (best && Math.abs(a - ba) <= ba * 0.001 && totalOf(r) < totalOf(best))) { ba = a; best = r; } } } return best; };
  const groups = new Map<number[][], any[]>();
  for (const w of holeWays) { const o = ownerOf(w); if (!o) continue; const arr = groups.get(o) || []; arr.push(w); groups.set(o, arr); }
  // P12R3: rings of one relation are one course (a boundary split by a road is still one course)
  const courses: { ring: number[][]; rings: number[][][]; holes: any[] }[] = [];
  for (const [ring, holes] of groups.entries()) { const rel = bRel.get(ring); const ex = rel ? courses.find((c) => bRel.get(c.ring) === rel) : null; if (ex) { ex.rings.push(ring); ex.holes.push(...holes); } else courses.push({ ring, rings: [ring], holes: [...holes] }); }
  // P12R3: each hole way's number and loop (suffix-aware), with relation membership as a loop label of last resort
  const relGroup = new Map<any, string>();
  els.forEach((e: any) => { if (e.type !== "relation" || !Array.isArray(e.members) || !e.tags || e.tags.leisure === "golf_course") return; const nm = String(e.tags.name || e.tags.ref || "").trim(); if (!nm) return;
    const ids = new Set(e.members.filter((m: any) => m.type === "way" || m.type == null).map((m: any) => m.ref)); const mine = holeWays.filter((w: any) => w.id != null && ids.has(w.id)); if (mine.length >= 2) mine.forEach((w: any) => { if (!relGroup.has(w)) relGroup.set(w, nm); }); });
  const hrOf = new Map<any, any>();
  // P12R3 (review) — a group read from a NAME tag is a nine only when the same words recur on several holes with
  // different numbers ("Red 1" .. "Red 9"). A hole's own name ("5 - Burn", "1 - Tea Olive") is unique to it: it is
  // not a loop, and relation membership (below) is then free to place the hole.
  const nameGroupN = new Map<string, Set<number>>();
  for (const w of holeWays) { const v0 = parseHoleRef((w as any).tags || {}); if (v0.gsrc === "name" && v0.group && v0.num != null) (nameGroupN.get(v0.group) || nameGroupN.set(v0.group, new Set()).get(v0.group)!).add(v0.num); }
  const HR = (w: any) => { let v = hrOf.get(w); if (!v) { v = parseHoleRef(w.tags || {}); if (v.gsrc === "name" && v.group && (nameGroupN.get(v.group)?.size || 0) < 2) v = { ...v, group: null, label: null, gsrc: "none" }; if (!v.group && relGroup.has(w)) { const g = parseHoleRef({ "golf:course": relGroup.get(w) }); v = { ...v, group: g.group, label: g.label }; } hrOf.set(w, v); } return v; };
  let chosenGroups: { ring: number[][]; rings: number[][][]; holes: any[] }[] = [];
  // QA4 — identity evidence of an automatic build (see src/lib/holeAssoc.ts identityFor): how the course this map
  // was built for (the name and point it was asked with) relates to the ONE OpenStreetMap course the holes were taken from.
  let idev: any = null;
  if (courses.length) {
    const distToCourse = (c: any) => Math.min(...c.holes.map((w: any) => hmHav(q, teeOf(w))));
    // WS-G: a boundary whose OSM name matches the course name ranks first (shared clubhouse coordinates).
    // P12 §2 (Greywalls): the match is GRADED. "Marquette Golf Club" is a subset of "Marquette Gc — Greywalls", so both
    // boundaries at that facility "matched" and the clubhouse point then picked the wrong 18. An exact token match (2)
    // now beats a subset match (1); and when the scorecard is known, the boundary whose holes can actually BE that
    // scorecard (measured hole by hole) beats one that cannot, whatever its name or position.
    const named = (c: any) => { const n = bName.get(c.ring); if (!nameHint || !n || !sameCourseName(nameHint, n)) return 0;
      const A = new Set(nameTokens(nameHint)), B = new Set(nameTokens(n)); return A.size === B.size && [...A].every((t) => B.has(t)) ? 2 : 1; };
    const FIT: Record<string, number> = { ok: 3, review: 2, unknown: 1, mismatch: 0 };
    const fit = (c: any) => (card && card.length >= 3 ? FIT[assocReport(c.holes.map((w: any) => ({ ref: HR(w).num, par: parseInt(w.tags.par) || null, line: hmRing(w.geometry) })), card).status] : 1);
    const pre = courses.map((c) => ({ c, named: named(c), fit: fit(c), contains: c.rings.some((r) => inBoundary(q, r)) ? 1 : 0, dist: distToCourse(c), n: c.holes.length }));
    // A course is a candidate when it is at the query point, OR it is this course by name, OR its holes fit the card
    // (the catalog coordinate is often the shared clubhouse, a kilometre from the other 18's first tee).
    let scored = pre.filter((x) => x.contains || x.dist < 400 || x.named > 0 || (card && card.length >= 3 && x.fit >= 2));
    // P12R3: the point lies inside a mapped course boundary that has NO mapped holes, and nothing else here is this
    // course by name, position or card: the course asked for is not mapped. Another course's holes are not offered.
    // The same when the only claim another course has is that it lies within 400 m of the point: a NAMED boundary with
    // no holes around the point is a different course from its neighbour.
    if (!opt?.list && opt?.pick == null && opt?.pickOsm == null) {
      const home = boundaries.filter((r) => inBoundary(q, r)).sort((a, b) => ringArea(a) - ringArea(b))[0];
      const holeless = home && !courses.some((c) => c.rings.includes(home) || (bRel.get(home) && bRel.get(c.ring) === bRel.get(home)));
      if (holeless) {
        const hn = bName.get(home) || "";
        if (hn) scored = scored.filter((x) => x.contains || x.named > 0 || (card && card.length >= 3 && x.fit >= 2) || (bName.get(x.c.ring) || "") === hn);
        if (!scored.length) return { available: false, reason: "no-holes-mapped", counts: { found: g("hole").length, courses: boundaries.length, holes: 0 }, ...(hn ? { osmName: hn } : {}) };
      }
    }
    if (!scored.length) scored = pre;
    // With a card, never start from geometry that cannot be this card while another candidate can.
    if (card && card.length >= 3 && scored.some((x) => x.fit >= 2)) scored = scored.filter((x) => x.fit >= 1);
    // Order: geometry that can be this card before geometry that cannot; then the name; then how WELL it fits (two
    // plausible, equally-named candidates); then the course under the query point, nearest, larger.
    scored.sort((a, b) => (b.fit > 0 ? 1 : 0) - (a.fit > 0 ? 1 : 0) || b.named - a.named || b.fit - a.fit || b.contains - a.contains || a.dist - b.dist || b.n - a.n);
    // Accumulate boundaries that move the running hole count TOWARD wantHoles. A 27/36-hole
    // facility is often drawn as separate pieces (an 18 plus a 9, or three 9s); this gathers all
    // of them while still stopping before it pulls in a genuinely different course nearby.
    // P12 §3 (admin mapping workspace): list every OSM course drawn at this facility, or build exactly the one chosen.
    // P12R §5 — a candidate is named by its OpenStreetMap boundary id, never by its position in the provider's answer.
    const oidOf = (c: any) => bId.get(c.ring) || `g${Math.round((c.ring?.[0]?.[0] || 0) * 1e4)}_${Math.round((c.ring?.[0]?.[1] || 0) * 1e4)}_${c.holes.length}`;
    if (opt?.list) return { candidates: pre.map((x) => ({ i: courses.indexOf(x.c), osmId: oidOf(x.c), name: bName.get(x.c.ring) || null, holes: x.n, atPoint: !!x.contains, meters: Math.round(x.dist), nameMatch: x.named, fit: x.fit,
      refs: x.c.holes.map((w: any) => HR(w).num).filter((n: any) => Number.isFinite(n)).sort((a: number, b: number) => a - b),
      loops: [...new Set(x.c.holes.map((w: any) => HR(w).label).filter(Boolean))] })) };
    if (opt?.pick != null) scored = pre.filter((x) => courses.indexOf(x.c) === opt.pick);
    if (opt?.pickOsm != null) { scored = pre.filter((x) => oidOf(x.c) === opt.pickOsm); if (!scored.length) return { available: false, reason: "osm-course-gone" }; }
    let cum = 0;
    for (const s of scored) {
      const after = cum + s.n;
      if (chosenGroups.length && wantHoles && Math.abs(after - wantHoles) > Math.abs(cum - wantHoles)) break;
      // P12R3: pieces of ONE facility are gathered; a boundary carrying a different course name is another course.
      if (chosenGroups.length && s.named < scored[0].named + (scored[0].named ? 0 : 1)) { const n0 = bName.get(chosenGroups[0].ring) || "", n1 = bName.get(s.c.ring) || ""; if (n0 && n1 && n0 !== n1) continue; }
      chosenGroups.push(s.c); cum = after;
      if (!wantHoles || cum >= wantHoles) break;
    }
    if (chosenGroups.length === 1 && nameHint && opt?.pick == null && opt?.pickOsm == null) { const me = pre.find((x) => x.c === chosenGroups[0]);
      // named 2 = the boundary's name is this course's name word for word; rivals = other courses in the answer named as well as this one
      if (me) idev = { key: identityKey(nameHint, qLat, qLng), named: me.named, at: me.contains, m: Math.round(me.dist), rivals: pre.filter((x) => x !== me && x.named >= me.named).length, n: me.n }; }
  }

  const rawFairways = fairways.length, rawRough = rough.length; let chosenRings: number[][][] = [];
  const insideRings = (c: number[], rings: number[][][]) => rings.some((ring) => hmInside(c, ring));
  const overlapsRings = (x: any, rings: number[][][]) => rings.some((ring) => hmInside(x.c, ring) || x.poly.some((p: number[]) => hmInside(p, ring)));
  if (chosenGroups.length) {
    const rings = chosenGroups.flatMap((c) => c.rings);
    let chosen = chosenGroups.flatMap((c) => c.holes);
    const chosenSet = new Set<any>(chosen);
    let rescued = false;
    // Recover holes of THIS course that the selection missed — whether they were left out by a
    // too-tight outline (orphans) or drawn as a separate OSM piece. We chain outward: a candidate
    // is pulled in if it sits within ~550m of a hole we already have, up to the expected count. A
    // genuinely different course nearby (e.g. Spyglass next to Pebble) is >550m away and never chains.
    if (wantHoles && chosen.length < wantHoles) {
      const candidates = holeWays.filter((w: any) => !chosenSet.has(w) && !ownerOf(w)); // P12R3: orphans only — never a hole inside another course's boundary
      const near = (w: any) => chosen.some((cw: any) =>
        hmHav(teeOf(w), teeOf(cw)) < 550 || hmHav(teeOf(w), endOf(cw)) < 550 ||
        hmHav(endOf(w), teeOf(cw)) < 550 || hmHav(endOf(w), endOf(cw)) < 550);
      let added = true;
      while (added && chosen.length < wantHoles) {
        added = false;
        for (const w of candidates) {
          if (chosenSet.has(w)) continue;
          if (chosen.length >= wantHoles) break;
          if (near(w)) { chosen.push(w); chosenSet.add(w); added = true; rescued = true; }
        }
      }
    }
    const hpts: number[][] = []; chosen.forEach((w: any) => { hpts.push(teeOf(w), endOf(w)); });
    const nearHole = (c: number[]) => hpts.some((p) => hmHav(c, p) < 90);
    chosenRings = rings;
    const keepC = (c: number[]) => insideRings(c, rings) || (rescued && nearHole(c));
    const keepX = (x: any) => overlapsRings(x, rings) || (rescued && nearHole(x.c));
    holeWays = chosen;
    greens = greens.filter((x: any) => keepC(x.c));
    // A big fairway/rough can straddle an imperfect boundary, so keep it if its centroid OR any vertex is inside.
    fairways = fairways.filter((x: any) => keepX(x));
    rough = rough.filter((x: any) => keepX(x));
    tees = tees.filter((x: any) => keepC(x.c));
    bunkers = bunkers.map((x: any) => (keepC(x.c) ? x : { ...x, out: true })); // (judged at the holes, like the water below)
    // Water is judged at the holes themselves (below). The outline only says which ponds are taken by their middle: it is often drawn along the shore, so
    // the lake beside a hole, or a river between two points of it, lies outside with every point it has.
    water = water.map((x: any) => (keepX(x) ? x : { ...x, out: true }));
  } else {
    // No course outline to filter against: a pond without a golf tag counts only when a hole runs along or across it, so we don't
    // render every neighborhood pond that happened to be within range.
    water = water.map((x: any) => (x.golf ? x : { ...x, out: true }));
  }

  // WS-G: the OSM name of the (first) chosen course boundary, so a saved map records which course it is.
  const osmName = chosenGroups.length ? (bName.get(chosenGroups[0].ring) || null) : null;
  const osmNameOf = () => osmName || "";
  const counts = { found: g("hole").length, courses: boundaries.length, holes: holeWays.length, greens: greens.length, fairways: fairways.length, rawFairways, rough: rough.length, rawRough, tees: tees.length, bunkers: bunkers.filter((x: any) => !x.out).length, water: water.filter((x: any) => !x.out).length };
  if (!holeWays.length) return { available: false, counts };

  const nearest = (c: number[], arr: any[]) => { let best: any = null, bd = 1e12; for (const a of arr) { const d = hmHav(c, a.c); if (d < bd) { bd = d; best = a; } } return { best, bd }; };
  // Each tee box belongs to the hole whose tee it sits nearest to — stops one hole's box
  // (e.g. an adjacent hole's tee that happens to be close) being grabbed by its neighbour.
  // OWNER5-HOLE — a golf=hole way is drawn tee -> green, but some are drawn backwards. When the START sits on a green
  // and the end is nowhere near one, reverse it so the tee (and the camera's playing orientation) is the real tee.
  // P12R3: the same test with every kind of evidence OSM offers — green outlines, pins / green points, tee boxes and
  // tee points. Reversed only when the start is at a green AND the end is not, or the end is at a tee while the start
  // is at a green-like point and at no tee. Otherwise the way is trusted as drawn.
  const allGreens = [...greens, ...greenPts], allTees = [...tees, ...teePts];
  const isReversed = (ring: number[][]) => {
    if (ring.length < 2) return false; const a = ring[0], z = ring[ring.length - 1];
    if (greens.length && nearest(a, greens).bd < 30 && nearest(z, greens).bd > 80) return true;
    if (allGreens.length && allTees.length && nearest(a, allGreens).bd < 30 && nearest(z, allGreens).bd > 80 && nearest(z, allTees).bd < 30 && nearest(a, allTees).bd > 60) return true;
    return false;
  };
  const orientLine = (ring: number[][]) => (isReversed(ring) ? ring.slice().reverse() : ring);

  // P12R3 — which loop(s) of this ground are being played. The mapped holes are split into loops (labels, then routing:
  // see groupHoles). ONE loop needs no choice. Several loops need positive evidence: the nines the layout names, the
  // distinguishing words of the course name, or the catalog card fitting exactly one loop. With none, the result stays
  // "ambiguous" (first of each number, withheld by the caller) and the loops are listed so a person can map them.
  const gItems = holeWays.map((w: any) => { const hr = HR(w), line = orientLine(hmRing(w.geometry)); return { num: hr.num, group: hr.group, label: hr.label, nameNum: hr.nameNum, tee: line[0] as any, green: line[line.length - 1] as any, id: w.id }; });
  const grouping = groupHoles(gItems);
  const numOf = new Map<any, number | null>(); holeWays.forEach((w: any, i: number) => numOf.set(w, grouping.nums[i]));
  const crossDup = (() => { const seenN = new Set<number>(); for (const n of grouping.nums) { if (n == null) continue; if (seenN.has(n)) return true; seenN.add(n); } return false; })();
  const nines = opt?.layout && /^n:/.test(opt.layout) ? opt.layout.slice(2).split("+").filter(Boolean) : opt?.group ? [opt.group] : null;
  // P12R3 (review) — nines numbered consecutively across the facility (1-9 / 10-18 / 19-27) share no number, yet a
  // named selection of nines ("n:blue+red") still has to pick ITS loops: selection also runs whenever nines are asked
  // for and the ground has several loops, or more numbered holes than those nines can hold. If the nines cannot be
  // matched to loops the result is ambiguous and withheld, never the raw 1..27 numbering served as holes 1..18.
  const numberedN = new Set(grouping.nums.filter((v) => v != null)).size;
  const layoutSel = !!nines && !!nines.length && (grouping.groups.length > 1 || (!opt?.group && numberedN > nines.length * 9));
  const multi = (grouping.groups.length > 1 && crossDup) || layoutSel;
  let selected: string[] | null = null, selHow: string | null = null, unresolved: string | null = null;
  let byCard: any = null;
  if (!grouping.determined) {
    unresolved = "loops cannot be told apart";
    // GAP1(c) — loops that share numbers and that routing could not separate at every step: the authoritative card of
    // the course being played may still say which hole of each number is its own (yardage and par sequence along the
    // routing; see pickLoopByCard). Accepted only on a decisive margin, for a whole nine / eighteen, and only when no
    // particular nines were asked for; otherwise the result stays withheld and the measured margin is reported.
    const rowsC = (card || []).map((c: any) => ({ num: Number(c.num), par: c.par ?? null, yards: c.yardsMax ?? c.yards ?? c.yardsMin ?? null })).filter((c: any) => Number.isInteger(c.num)).sort((a: any, b: any) => a.num - b.num);
    const numsAll = grouping.nums.filter((v) => v != null) as number[]; const maxN = numsAll.length ? Math.max(...numsAll) : 0;
    const shape = !nines && !opt?.group && numsAll.length === holeWays.length && rowsC.every((c: any, i: number) => c.num === i + 1) ? (maxN <= 9 && rowsC.length === 9 ? "nine" : maxN <= 9 && rowsC.length === 18 ? "two-nines" : maxN > 9 && maxN <= 18 && rowsC.length === 18 ? "eighteen" : null) : null;
    if (shape) {
      const lenOf = (w: any) => { const l = orientLine(hmRing(w.geometry)); let m = 0; for (let i = 1; i < l.length; i++) m += hmHav(l[i - 1], l[i]); return hmYds(m); };
      const its = holeWays.map((w: any, i: number) => ({ num: grouping.nums[i], tee: gItems[i].tee, green: gItems[i].green, len: lenOf(w), par: parseInt(w.tags.par) || null }));
      const res = shape === "two-nines" ? [pickLoopByCard(its, rowsC.slice(0, 9)), pickLoopByCard(its, rowsC.slice(9), { numOf: (n: number) => n - 9 })] : [pickLoopByCard(its, rowsC)];
      const all = res.flatMap((r) => r.pick); const disjoint = new Set(all).size === all.length;
      const worst = res.slice().sort((a, b) => (a.margin ?? -1) - (b.margin ?? -1))[0];
      byCard = { by: res.every((r) => r.decisive) && disjoint ? "card" : "withheld", margin: worst.margin, need: worst.need ?? null, meanFit: Math.max(...res.map((r) => r.meanFit ?? 0)), ...(res.every((r) => r.decisive) && !disjoint ? { why: "the two nines of the card chose the same mapped holes" } : worst.why ? { why: worst.why } : {}) };
      if (byCard.by === "card") {
        const pos = new Map<any, number>(); res.forEach((r) => r.pick.forEach((i) => pos.set(holeWays[i], r.refs[i] as number)));
        holeWays = holeWays.filter((w: any) => pos.has(w)); for (const w of holeWays) numOf.set(w, pos.get(w) as number);
        unresolved = null; grouping.notes.push(`routing alone could not separate the loops; the scorecard chose this course's holes (margin ${byCard.margin ?? "no alternative"}, needed ${byCard.need})`);
      } else grouping.notes.push(`routing could not separate the loops and the scorecard did not settle it${byCard.margin != null ? ` (margin ${byCard.margin}, needed ${byCard.need})` : ""}${byCard.why ? `: ${byCard.why}` : ""}`);
    }
  }
  else if (multi) {
    const byKey = (k: string) => grouping.groups.find((x) => x.key === k)!;
    // P12R3 — an administrator's stored assignment (nine -> loop key) decides before any name is compared. It is honoured
    // only while a loop with that key still starts where it did when it was assigned (OpenStreetMap may have changed):
    // undefined = nothing stored for that nine, null = stored but no longer matching (never guessed around).
    const LM = !opt?.group && opt?.loopMap ? opt.loopMap : null; let usedLink = false, brokenLink = false;
    const linked = (nm: string): string | null | undefined => { const l = LM ? LM[nm] : null; if (!l) return undefined; usedLink = true;
      const g0 = grouping.groups.find((x) => x.key === l.loop); const st: any = l.start;
      if (!g0 || (Array.isArray(st) && st.length >= 2 && g0.start && haversineMeters(Number(g0.start[0]), Number(g0.start[1]), Number(st[0]), Number(st[1])) > 80)) { brokenLink = true; return null; } return g0.key; };
    const wholeLink = !nines ? linked("") : undefined;
    if (nines) {
      const picked = nines.map((nm) => { const k = linked(nm); if (k !== undefined) return k; const c = grouping.groups.filter((x) => (opt?.group ? x.key === nm : groupMatchesName(x, nm, { initial: true }))); return c.length === 1 ? c[0].key : null; });
      if (picked.every(Boolean) && new Set(picked).size === picked.length) { selected = picked as string[]; selHow = opt?.group ? "picked" : usedLink ? "assigned" : "layout"; }
      else unresolved = brokenLink ? "the loop assigned to this course's nine no longer matches the loops mapped in OpenStreetMap" : `the nines asked for (${nines.join(" + ")}) do not name loops mapped here`;
    } else if (wholeLink !== undefined) {
      if (wholeLink) { selected = [wholeLink]; selHow = "assigned"; } else unresolved = "the loop assigned to this course no longer matches the loops mapped in OpenStreetMap";
    } else {
      // the words of the course name that the OSM boundary's own name does not have ("... — West Course", "... 西コース")
      // P12R3 (review) — a leftover word names a loop only when it IS the loop's name or a compass word for it; a
      // town, a state or a marketing word ("Elkhorn", "Event Center", "Est. 1891", "Women's") never picks a one-letter
      // loop by its initial. Elided articles (l', d'), possessives and an "Est. <year>" mark are not words of the name.
      const tk = (x: string) => String(x || "").normalize("NFKC").toLowerCase().replace(/\best(?:ablished|d)?\.?\s*(?:in\s+)?\d{4}\b/g, " ").replace(/(^|[^\p{L}])\p{L}['’](?=\p{L})/gu, "$1").replace(/['’]s(?![\p{L}])/gu, "").match(/[\p{L}\p{N}]+/gu) || [];
      const own = new Set(tk(osmNameOf())); const rest = nameHint ? tk(nameHint).filter((t: string) => !own.has(t)) : [];
      const byName = rest.length ? grouping.groups.filter((x) => groupMatchesName(x, rest.join(" ")) || rest.some((t: string) => groupMatchesName(x, t))) : [];
      if (byName.length === 1) { selected = [byName[0].key]; selHow = "name"; }
      else if (card && card.length >= 3) {
        const st = grouping.groups.map((x) => ({ k: x.key, s: assocReport(x.idx.map((i) => ({ ref: grouping.nums[i], par: parseInt(holeWays[i].tags.par) || null, line: hmRing(holeWays[i].geometry) })), card).status }));
        const good = st.filter((x) => x.s === "ok"); if (good.length === 1 && !st.some((x) => x.s === "review")) { selected = [good[0].k]; selHow = "card"; }
      }
      if (!selected) unresolved = "several loops are mapped here and nothing says which one this course is";
    }
    if (selected) {
      // play order: the first nine as numbered; a later nine numbered 1-9 follows on (10-18); one numbered 10-18 stays.
      const pos = new Map<any, number>(); let okNum = true;
      selected.forEach((k, j) => { const gk = byKey(k); for (const i of gk.idx) { const n0 = grouping.nums[i]; if (n0 == null) continue;
        if (selected!.length === 1) pos.set(holeWays[i], n0); else if (new Set(gk.nums.map((v) => Math.floor((v - 1) / 9))).size === 1) pos.set(holeWays[i], j * 9 + ((n0 - 1) % 9) + 1); /* one nine, wherever the facility numbers it: 1-9, 10-18, 19-27 ... */ else okNum = false; } });
      if (!okNum) { selected = null; selHow = null; unresolved = "a loop asked for as a nine is not numbered as one nine"; }
      else { const keep = new Set(selected.flatMap((k) => byKey(k).idx.map((i) => holeWays[i]))); holeWays = holeWays.filter((w: any) => keep.has(w)); for (const w of holeWays) numOf.set(w, pos.get(w) ?? null); }
    }
  }
  const holeStarts = holeWays.map((w: any) => orientLine(hmRing(w.geometry))[0]);

  let holes = holeWays.map((w: any) => {
    const raw = hmRing(w.geometry); const rev = isReversed(raw);
    const line = rev ? raw.slice().reverse() : raw;   // OWNER5-HOLE
    const tee = line[0], gEnd = line[line.length - 1];
    const ref = numOf.get(w) as any;
    const par = parseInt(w.tags.par) || null;
    const gn = nearest(gEnd, greens);
    const green = gn.best && gn.bd < 80 ? gn.best : null;
    // P12R3: no green outline — a pin / green point near the end of the line is the green centre.
    const gp = !green && greenPts.length ? nearest(gEnd, greenPts) : null; const pin = gp && gp.best && gp.bd < 50 ? gp.best : null;
    const greenC = green ? green.c : pin ? pin.c : gEnd;
    // Fairways: sample points along the actual play line (follows doglegs) and keep every
    // fairway polygon the line runs through. OSM splits a hole's fairway into several pieces.
    const mid = [(tee[0] + gEnd[0]) / 2, (tee[1] + gEnd[1]) / 2];
    const lineSamples: number[][] = [];
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1];
      for (let s = 0; s <= 12; s++) { const t = s / 12; lineSamples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    let holeFairways = fairways.filter((f: any) => lineSamples.some((p) => hmInside(p, f.poly))).map((f: any) => f.poly);
    if (!holeFairways.length) { const fw = nearest(mid, fairways); if (fw.best && fw.bd < 100) holeFairways = [fw.best.poly]; }
    // Rough: pieces the play line runs through, but skip any sitting well behind the tee
    // (a stray between-holes patch behind the box rather than the hole's own rough).
    const holeRough = rough.filter((r: any) => lineSamples.some((p) => hmInside(p, r.poly)) && hmAlong(r.c, tee, gEnd) > -45).map((r: any) => r.poly);
    // Tee boxes: a golf=tee polygon belongs here only if THIS hole's tee is the closest of all
    // holes (within a generous cap that still reaches the forward tees ahead of the back tee).
    const holeTees = tees.filter((t: any) => {
      const dMine = hmHav(t.c, tee);
      if (dMine > 95) return false;
      let dBest = 1e12; for (const s of holeStarts) { const d = hmHav(t.c, s); if (d < dBest) dBest = d; }
      return dMine <= dBest + 0.5;
    }).map((t: any) => t.poly);
    // Bunkers attach only if close to the tee->green corridor AND well past the tee
    // (drops a neighbouring hole's greenside sand that merely sits beside this tee).
    const teeToGreenM = hmHav(tee, greenC);
    // Sand belongs to a hole by its middle; a long waste area the hole runs through has its middle anywhere, and one just past the course outline
    // is as much on the hole as one just inside it.
    const hazBunkers = bunkers.filter((h: any) => { const al = hmAlong(h.c, tee, gEnd); return (hmPerpToPath(h.c, line) < 35 && al > 25 && al < teeToGreenM + 35) || toLine(h.poly, h.holes, line) === 0; }); for (const h of hazBunkers as any[]) if (h.out) { h.out = false; counts.bunkers++; }
    // Water is this hole's when its middle or its shore lies near the line (forced tee carries are legit): the middle of a lake says nothing about the hole
    // that runs along it. Of a lake or river far larger than the hole only the part around the hole is kept.
    const hazWater: any[] = [], withheld: any[] = [];
    const open = (what: string, r: number[][]) => withheld.push({ kind: "water", code: "open", detail: `Water: ${what} (a gap of ${endsApart(r)} m)` });
    for (const h of water) {
      if (h.open) { if (toLine(h.poly, undefined, line, false) < WATER_BY_M) { if (h.part) partial = true; else open("the outline does not close", h.poly); } continue; }
      const by = toLine(h.poly, h.holes, line) < WATER_BY_M, vast = isVast(h.poly, line); if (!(by || (!h.out && !vast && hmPerpToPath(h.c, line) < 55))) continue;
      if (h.part) partial = true; for (const r of h.loose || []) if (toLine(r, undefined, line, false) < 60) open("an island in it does not close", r);
      const near = vast ? nearPart(h.poly, h.holes, line) : h;
      if (near) { if (h.out) { h.out = false; counts.water++; } hazWater.push(near === h ? h : { ...h, ...near, holes: near.holes, cut: true, c: ringMean(near.poly) }); }
    }
    if (!partial && unfinished.some((r) => toLine(r, undefined, line, false) < WATER_BY_M)) partial = true;
    const hazards = [...hazBunkers, ...hazWater]
      .map((h) => ({ kind: h.kind, poly: h.poly, ...(h.holes?.length ? { holes: h.holes } : {}), ...(h.cut ? { cut: true } : {}), c: h.c, yards: hmYds(hmHav(tee, h.c)) }));
    // P12R3 — how this hole's geometry was obtained (reported, never hidden): g/t = green / tee from an outline
    // ("area"), a point ("node") or only the end of the hole line ("end"); two = a straight two-point line;
    // rev = drawn green-to-tee and turned round; in = tee and green inside the chosen course boundary (1/0).
    const tp = !holeTees.length && teePts.length ? nearest(tee, teePts) : null;
    const q: any = { g: green ? "area" : pin ? "node" : "end", t: holeTees.length ? "area" : tp && tp.best && tp.bd < 40 ? "node" : "end" };
    if (line.length === 2) q.two = 1; if (rev) q.rev = 1;
    if (chosenRings.length) { const inT = chosenRings.some((r) => inBoundary(tee, r)), inG = chosenRings.some((r) => inBoundary(greenC, r)); q.in = inT && inG ? 1 : 0;
      // P12R3 — HOW FAR outside (metres from the nearest boundary edge, the farther of tee and green; `og` = the green's
      // own distance). A boundary drawn a little tight is common; a hole far outside it is not this course's hole.
      if (!q.in) { const far = (pt: number[]) => Math.round(Math.min(...chosenRings.map((r) => hmPerpToPath(pt, r)))); const ot = inT ? 0 : far(tee), og = inG ? 0 : far(greenC); q.out = Math.max(ot, og); q.og = og; } }
    return { ref: ref != null && isFinite(ref) ? ref : null, par, line, tee, green: green ? green.poly : null, greenC, fairways: holeFairways, rough: holeRough, tees: holeTees, hazards, ...(withheld.length ? { withheld: withheld.filter((x, i) => withheld.findIndex((y) => y.detail === x.detail) === i) } : {}), teeToGreenYds: hmYds(hmHav(tee, greenC)), q };
  }).sort((a: any, b: any) => (a.ref || 99) - (b.ref || 99));

  // Safety net: if duplicate hole numbers remain, keep the first of each.
  // P12R §1/§2 — but say so: two mapped holes with the same number inside the chosen ground (three nines each numbered
  // 1-9, two 18s inside one boundary) means "the first of each" may be a BLEND of different nines or courses. The
  // numbers are reported as `ambiguous`; such a map is never banked and its guidance is held unless a person verified it.
  const seen = new Set<number>(); const dupRefs = new Set<number>();
  holes = holes.filter((h: any) => { if (h.ref == null) return true; if (seen.has(h.ref)) { dupRefs.add(h.ref); return false; } seen.add(h.ref); return true; });
  // A suffix on the number ("1N", "Birr - 1") names a nine the parser cannot select: the same ambiguity.
  // P12R3: a label on the number ("1N", "East 3") is no longer ambiguous in itself — only an UNRESOLVED choice of loop is.
  const suffixed = unresolved ? holeWays.filter((w: any) => !!HR(w).group).length : 0;
  const ambiguous = dupRefs.size || unresolved ? { dup: [...dupRefs].sort((a2, b2) => a2 - b2), suffixed, ways: holeWays.length, ...(unresolved ? { why: unresolved, ...(grouping.determined && multi ? { loopChoice: true } : {}) } : {}) } : null; // loopChoice: the loops are known, which one is played is not (an administrator's nine-to-loop assignment settles it)
  // The loops mapped on this ground (so an administrator, or a layout's nine names, can be matched to them).
  const loops = grouping.groups.length > 1 || grouping.groups.some((x) => x.key) ? grouping.groups.map((x) => ({ key: x.key, label: x.label, source: x.source, holes: x.holes, nums: x.nums, missing: x.missing, dup: x.dup, start: x.start })) : null;
  if (openBoundaries) (counts as any).openBoundaries = openBoundaries; if (stitched) (counts as any).stitchedBoundaries = stitched;

  if (idev) { idev.single = !loops && !ambiguous && !byCard && holes.length === idev.n; delete idev.n; }
  return { available: true, shapes: SHAPES, counts, holes, ...(partial ? { partial: true } : {}), ...(osmName ? { osmName } : {}), ...(idev ? { idev } : {}), ...(ambiguous ? { ambiguous } : {}), ...(byCard ? { numbering: { ...byCard, holes: holes.length, how: "loop" } } : {}),
    ...(loops ? { loops, ...(selected ? { loop: selected, loopBy: selHow } : {}), ...(grouping.notes.length ? { loopNotes: grouping.notes.slice(0, 6) } : {}) } : {}) };
}

// ---- Phase 0: normalized per-feature coverage metadata ----
// Stamps provenance / confidence / status onto a hole map WITHOUT touching its geometry, so legacy
// and new maps read uniformly and nothing about rendering changes. status: present (geometry exists),
// unknown (missing — we don't claim it's absent), absent-confirmed (only ever set by validation later).
const PROV_CONF: Record<string, number> = { verified: 0.95, crowd: 0.8, osm: 0.6, auto: 0.5 };
function normalizeHoleMap(map: any, sourceProvenance?: string): any {
  if (!map || typeof map !== "object") return map;
  const prov = sourceProvenance || map.provenance || (map.source === "mapped" ? "crowd" : "osm");
  const baseConf = PROV_CONF[prov] ?? 0.6;
  if (!map.provenance) map.provenance = prov;
  if (map.confidence == null) map.confidence = baseConf;
  if (Array.isArray(map.holes)) {
    for (const h of map.holes) {
      if (!h || typeof h !== "object" || h.coverage) continue;
      const has: Record<string, boolean> = {
        green: !!(h.green && h.green.length) || Array.isArray(h.greenC),
        fairway: Array.isArray(h.fairways) && h.fairways.length > 0,
        tee: (Array.isArray(h.tees) && h.tees.length > 0) || Array.isArray(h.tee),
        bunker: Array.isArray(h.hazards) && h.hazards.some((x: any) => x.kind === "bunker"),
        water: Array.isArray(h.hazards) && h.hazards.some((x: any) => x.kind === "water"),
      };
      h.coverage = {};
      for (const k of ["green", "fairway", "tee", "bunker", "water"]) {
        h.coverage[k] = { status: has[k] ? "present" : Array.isArray(h.none) && h.none.includes(k) ? "absent-confirmed" : "unknown", provenance: prov, confidence: has[k] ? baseConf : 0 };
      }
    }
  }
  return map;
}
// Per-feature coverage summary (present / absent-confirmed / unknown across holes).
function coverageReport(map: any): any {
  const holes = Array.isArray(map?.holes) ? map.holes : [];
  const rep: any = { holes: holes.length, provenance: map?.provenance || null, confidence: map?.confidence ?? null, byFeature: {} };
  for (const t of ["green", "fairway", "tee", "bunker", "water"]) {
    let present = 0, absentConfirmed = 0, unknown = 0;
    for (const h of holes) {
      const s = h?.coverage?.[t]?.status || "unknown";
      if (s === "present") present++; else if (s === "absent-confirmed") absentConfirmed++; else unknown++;
    }
    rep.byFeature[t] = { present, absentConfirmed, unknown };
  }
  return rep;
}

// Create a round/outing GolfRound and wire up its catalog registrations. Shared by the public
// /api/round route and the org-scoped outing route. An outing stamped env="test" is kept OUT of the
// public near-course field index and the usage analytics, so sandbox activity never contaminates
// real data — isolation enforced here in the actual creation path, not only via helpers.
// P10-C: `fixed` (internal callers only — never from a client body) pre-assigns the code + host token so an
// interrupted league start re-creates the SAME round (GolfRound /init is a no-op once initialized). `tag` proves the
// existing round is this start's own and not an unrelated round that happens to share the code.
// P11-4 — server-side course gate for COMPETITION snapshots (outings, tournaments, league rounds; Cups use the
// catalog part through cupCourseFlagged). A UI block alone can be bypassed by an older client or a direct API call,
// so this runs where the snapshot is created. It checks: par on every hole; a stroke index permutation whenever net
// strokes can apply (anything but a gross-only event); that the snapshot is the SELECTED tee's card when the tee is
// named; and that the card is not a catalog card flagged for course-data review. A casual round is never gated here
// (it keeps an honest raw-score experience; Home already refuses a card with no par).
// The gate records the authority it accepted on cfg (courseId, courseRev, courseSource) so the round snapshot carries it.
// P12 §4 — who may FIND the GS2 Test Golf Club's course in search: a platform owner, or a member of the sandbox
// organization. Decided on the server from the signed-in account; everyone else's search never returns it.
async function sandboxEligible(env: Env, request: Request): Promise<{ id: string } | null> {
  if (!request.headers.get("x-account-id")) return null;
  const a = await accountAuth(env, request).catch(() => null); if (!a) return null;
  return (await sandboxEligibleId(env as any, a.id)) ? { id: a.id } : null; // P12R3: one rule, shared with the round object; fails closed
}
// P12R3 — tri-state: true / false when the catalog ANSWERS with a boolean; null when it cannot (outage, 5xx, non-JSON,
// missing or mistyped field). Callers treat null as "could be the test course" and refuse.
async function sandboxFlag(env: Env, courseId: string): Promise<boolean | null> {
  try { const r: any = await Promise.race([catalog(env).fetch(`https://do/issandbox?id=${encodeURIComponent(courseId)}`), new Promise((res) => setTimeout(() => res(null), 3000))]); if (!r || r.status !== 200) return null; /* a catalog that does not answer in 3 s has not answered */ const d: any = await r.json().catch(() => null); return d && typeof d === "object" && typeof d.sandbox === "boolean" ? d.sandbox : null; } catch { return null; }
}
// P12R3 — the test rounds the catalog knows about (worker-internal list; newest first).
/** P16-B — is this round (r:CODE) or Ryder Cup match (c:id) a real one? The round and the Cup say so themselves. "unknown": they answered, and it is not known to be real.
 *  null = no answer now; the phone tries again. */
async function shotEnv(env: Env, acct: string, round: string, cup: unknown, cups: string[]): Promise<"prod" | "test" | "unknown" | null> {
  const id = round.slice(2);
  if (round.startsWith("r:")) {
    try { const r = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(id.toUpperCase())).fetch("https://do/acct-resolve", { headers: { "x-account": acct } }); if (r.status === 410) return "unknown"; const s: any = r.ok ? await r.json() : null; if (!s?.ok) return null;
      return s.sbx === true || s.env === "test" ? "test" : s.exists === false || s.envSet === false ? "unknown" : "prod"; } catch { return null; }
  }
  const codes = [...new Set([String(cup || ""), ...cups].map((c) => c.toUpperCase()).filter((c) => /^[A-Z0-9]{3,16}$/.test(c)))].slice(0, 61); let sure = true;
  const got = await Promise.all(codes.map(async (c) => { try { const r = await env.CUP_EVENT.get(env.CUP_EVENT.idFromName(c)).fetch("https://do/__match-env", { method: "POST", body: JSON.stringify({ match: id }) }); if (r.status === 404 || r.status === 410) return null; const s: any = r.ok ? await r.json() : null; if (!s?.ok) { sure = false; return null; } return s.has ? (s.env as string | null) || "unknown" : null; } catch { sure = false; return null; } }));
  const e = got.includes("test") ? "test" : got.find((x) => x); return e === "test" || e === "prod" || e === "unknown" ? e : sure ? "unknown" : null;
}
async function sandboxRoundCodes(env: Env): Promise<string[]> {
  try { const d: any = await (await catalog(env).fetch("https://do/sandboxcourse", { method: "POST", body: JSON.stringify({ activity: true, all: true }) })).json(); return (Array.isArray(d?.codes) ? d.codes : (Array.isArray(d?.rounds) ? d.rounds.map((x: any) => x?.code) : [])).map((x: any) => String(x || "").toUpperCase()).filter((c: string) => /^[A-Z0-9]{3,12}$/.test(c)); } catch { return []; }
}
// P12R3 — a tester has just lost access: tell every known test round to forget the account and close its sockets NOW.
// Best effort by design: the round object itself re-checks eligibility on every request and before every socket
// message, so a round this push cannot reach still refuses the account.
async function sandboxRevokePush(env: Env, accountId: string): Promise<{ rounds: number; sockets: number }> {
  let rounds = 0, sockets = 0;
  await Promise.all((await sandboxRoundCodes(env)).map(async (code) => {
    try { const d: any = await (await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)).fetch("https://do/sbx-revoke", { method: "POST", body: JSON.stringify({ accountId }) })).json(); if (d && d.ok) { rounds++; sockets += Number(d.closed) || 0; } } catch { /* the round's own re-check covers it */ }
  }));
  return { rounds, sockets };
}
// P12R §3 — fail closed: when the catalog cannot answer, anything that LOOKS like the test course (its name, or a point
// at its synthetic location) is treated as the test course, so an outage can never turn a test round into real golf.
const looksSandbox = (cfg: any): boolean => {
  if (namesSandbox(cfg?.courseName)) return true; // spacing, case and punctuation do not make it another course
  const la = Number(cfg?.lat), ln = Number(cfg?.lng);
  return Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la - SANDBOX_ORIGIN[0]) < 0.004 && Math.abs(ln - SANDBOX_ORIGIN[1]) < 0.005;
};
async function sandboxCourseStrict(env: Env, cfg: any): Promise<boolean | null> {
  if (cfg?.courseId && typeof cfg.courseId === "string") {
    let f = await sandboxFlag(env, cfg.courseId); if (f === null) f = await sandboxFlag(env, cfg.courseId); // one retry
    // P12R3: a "no" for the id does not clear a request that still names the test course or sits on its ground; and
    // when the catalog cannot say what this id is, the answer is "unknown" (the caller refuses; it never guesses "real").
    return f === true || looksSandbox(cfg) ? true : (f === null ? null : false);
  }
  return looksSandbox(cfg);
}
async function competitionCourseGate(env: Env, cfg: any, opts?: { requireCourse?: boolean }) {
  // P12 §4 — the synthetic test course can only host sandbox play: a production competition is refused outright.
  // P12R3 (review) — every competition shape is covered (a league start passes roundType, not cfg.league), and a card
  // that only NAMES the test course or sits on its ground is refused too; courseGate + the catalog's /compcheck refuse a
  // sandbox record again for every caller that reaches them directly (Cup, tournament engine).
  const isComp = !!(cfg.outing || cfg.league || cfg.tournament || cfg.roundType === "league" || cfg.roundType === "tournament" || opts?.requireCourse);
  const sbGate = normEnv(cfg.env) !== "test" && isComp ? (looksSandbox(cfg) ? true : (typeof cfg.courseId === "string" && cfg.courseId ? await sandboxFlag(env, cfg.courseId) : false)) : false;
  // P12R3 — fail closed: a catalog that cannot say whether this is the test course does not get a production competition.
  if (sbGate === null) return { error: "course-unavailable", message: "Course data is briefly unavailable. Try again in a moment.", status: 503 };
  if (sbGate)
    return { error: "sandbox-course", message: `${SANDBOX_NAME} is a test course. It can only be used for test rounds and the test club's own events.`, status: 422 };
  const c = { ...cfg, env: normEnv(cfg.env) }; const g = await courseGate(env, c, opts);
  if (!g) for (const k of ["courseId", "courseRev", "courseSource", "teeCard"]) if (c[k] != null) cfg[k] = c[k];
  return g;
}

async function createRound(env: Env, ctx: ExecutionContext, cfg: any, fixed?: { code: string; adminToken: string; tag: string }, creatorAcct?: string | null): Promise<{ code: string; adminToken: string; lat?: number; lng?: number; existed?: boolean }> {
  const code = fixed?.code || genCode();
  const adminToken = fixed?.adminToken || genCode(20);
  const isTest = normEnv(cfg.env) === "test";
  const v0 = validLatLng(cfg.lat, cfg.lng); // P10-F: a missing/zero/invalid coordinate is "unknown", never (0,0)
  let lat: any = v0 ? v0.lat : undefined, lng: any = v0 ? v0.lng : undefined;
  let geocoded = false; // P11-C: coordinates looked up FROM the name are never identity evidence
  if (!v0 && cfg.courseName) {
    try { const gg = await geocodeCourse(env, cfg.courseName, cfg.courseWhere || ""); const vg = gg ? validLatLng(gg.lat, gg.lng) : null; if (vg) { lat = vg.lat; lng = vg.lng; geocoded = true; } } catch { /* non-fatal */ }
  }
  const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
  const { save: osmSave } = isTest ? { save: null } : await roundMapCourse(env, cfg);
  const onFile = cfg.cardScanned === true, doubt = onFile && cfg.cardDoubt && typeof cfg.cardDoubt === "object" ? { read: String(cfg.cardDoubt.read || "").slice(0, 80), by: cfg.cardDoubt.by === "holes" ? "holes" : "name" } : null;
  /** What this round's course card says, for the shared record (`more`: the map's own name and place for a course found there). */
  const saveCard = async (more: any): Promise<string | null> => {
    let catHoles = Array.isArray(cfg.catalogHoles) && cfg.catalogHoles.length ? cfg.catalogHoles : cfg.course;
    let catTees = Array.isArray(cfg.catalogTees) && cfg.catalogTees.length ? cfg.catalogTees : (cfg.tees || null);
    // P11-A — an estimated stroke index never becomes shared card data: bank it as unknown (0). (A card of named nines carries each nine's own row as read.)
    if (cfg.siEstimated && !catHoles.some((h: any) => h?.nine)) {
      const only = Array.isArray(cfg.siGuessed) && cfg.siGuessed.length ? new Set(cfg.siGuessed.map(Number)) : null; // the holes it was worked out for; the ones that were read stay
      const z = (hs: any) => (Array.isArray(hs) ? hs.map((h: any) => (h && typeof h === "object" && (!only || only.has(Number(h.num))) ? { ...h, si: 0 } : h)) : hs);
      catHoles = z(catHoles); if (Array.isArray(catTees)) catTees = catTees.map((t: any) => (t && typeof t === "object" ? { ...t, holes: z(t.holes) } : t));
    }
    const up: any = await (await catalog(env).fetch("https://do/upsert", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: cfg.courseName, where: cfg.courseWhere || "", lat: lat ?? null, lng: lng ?? null, holes: catHoles, tees: catTees, defaultTee: cfg.teeName || cfg.defaultTee || null, courseId: cfg.courseId || null, source: "round", coordsFromName: geocoded, ...(onFile ? { scanned: true } : {}), ...(doubt ? { doubt } : {}), ...more }) })).json().catch(() => null);
    return up && typeof up.id === "string" ? up.id : null;
  };
  const fromPlace = (h: OsmHit) => ({ name: h.name, where: h.where, lat: h.lat, lng: h.lng, coordSrc: "geometry", coordsFromName: false, ext: { osm: h.id.slice(4) } });
  if (osmSave && Array.isArray(cfg.course) && cfg.course.length) { // the map's course gets its scorecard: known by the time the round opens when the map was just asked
    const c: any = await (caches as any).default.match(osmPlaceKey(osmSave)).then((r: any) => (r ? r.json() : null)).catch(() => null), hit = c?.id === osmSave ? (c as OsmHit) : null;
    if (hit) { const id = await saveCard(fromPlace(hit)).catch(() => null); if (id) { cfg.courseId = id; delete cfg.osmId; } }
    else ctx.waitUntil((async () => { const p = await osmPlace(env, osmSave); await saveCard(p ? fromPlace(p.hit) : {}); })().catch(() => {}));
  }
  // Tee categories — the card each golfer is scored on is resolved here (worker/teeCards.ts), never taken from the client.
  if (cfg && typeof cfg === "object") await applyTeeCards(cfg, isTest ? null : (body: any) => catalog(env).fetch("https://do/compcheck", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => (r.ok ? r.json() : null)));
  const { lgTag: _dropTag, creatorAcct: _dropCreator, cardScanned: _dropScan, cardDoubt: _dropDoubt, siGuessed: _dropGuess, ...clean } = cfg || {}; // a client can never plant a tag (or a creator account: P12E)
  // P12R3 (review, SB5) — an event of the SANDBOX organisation on the test course is a test-course round like any other:
  // readable and joinable only by an authorised tester account (the round object's account-bound gate). Decided here
  // from server facts (the event's organisation, the catalog's answer for the course id, the test course's own name and
  // ground), never from a client flag. A catalog that cannot answer is treated as "the test course" (fail closed). No
  // other organisation's event is ever gated: its guest flow is unchanged.
  // P13 (workstream D) — EVERY event of the sandbox organisation is gated by default, whatever ground it is held on (a
  // test event on a real course's geometry is still test activity): the round object decides that from its own stored
  // organisation on every request (GolfRound.sbxOn), so events created before this build are covered too. The flag
  // written here stays "on the test course", so the recovery switch SANDBOX_EVENTS_GATE="course" restores exactly the
  // Package 12 rule.
  let sbxEvent = false;
  if (cfg.orgId === SANDBOX_ORG_ID) sbxEvent = (await sandboxCourseStrict(env, { courseId: cfg.courseId, courseName: cfg.courseName, lat, lng })) !== false;
  const ir: any = await (await stub.fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...clean, code, adminToken, lat, lng, env: normEnv(cfg.env), orgId: cfg.orgId || null, ...(fixed ? { lgTag: fixed.tag } : {}), ...(creatorAcct ? { creatorAcct } : {}), ...(sbxEvent ? { sbxRound: true } : {}) }) })).json().catch(() => ({}));
  if (fixed && ir?.existed && ir?.lgTag !== fixed.tag) throw new Error("code-collision");
  if (!fixed && ir?.existed) return createRound(env, ctx, cfg, undefined, creatorAcct); // P15-E: a used (or deleted) code is never handed out again
  if (fixed && ir?.existed) return { code, adminToken, lat, lng, existed: true }; // a retry: counters + catalog already done
  // Usage counters (fire-and-forget) — skipped for test/sandbox activity so analytics stay clean.
  if (!isTest) {
    const players = Array.isArray(cfg.players) ? cfg.players.length : 0;
    ctx.waitUntil(catalog(env).fetch("https://do/bump", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "round" }) }).catch(() => {}));
    if (players) ctx.waitUntil(catalog(env).fetch("https://do/bump", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "players", n: players }) }).catch(() => {}));
  }
  let upId: string | null = null;
  // A test/sandbox round never writes to the SHARED course catalog — it selects existing layouts only,
  // so sandbox play can't create or overwrite real course geometry (or feed AutoMapper datasets).
  // P11 — an explicit custom competition card is the event's own card: it never writes to the shared catalog.
  // Tee categories — a round scored on a CATEGORY's row (women's par / stroke index on a shared tee) never banks that
  // row as the tee's own: nothing is written to the shared record from it (the category row came FROM that record).
  if (!isTest && !osmSave && cfg.cardFrom !== "map" && !cfg.teeCategory && cfg.courseSource !== "custom" && cfg.courseName && Array.isArray(cfg.course) && cfg.course.length) {
    try { upId = await saveCard({}); } catch { /* non-fatal */ }
  }
  // P12F — Mapping Center demand for MISSING courses: a production round at a course the catalog has no authoritative
  // record of (a typed course, a golfer-created record, an event's own card). The catalog decides (it knows what is
  // authoritative) and keeps one bounded, deduplicated row per course name + place: a count, never a golfer.
  if (!isTest && cfg.courseName && cfg.courseSource !== "catalog" && !namesSandbox(cfg.courseName))
    ctx.waitUntil(catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "missing", name: cfg.courseName, where: cfg.courseWhere || "", lat: geocoded ? null : lat ?? null, lng: geocoded ? null : lng ?? null, cid: upId || (validCourseId(cfg.courseId) ? cfg.courseId : null) }) }).catch(() => {}));
  // Register a PROD round at its course for the near-course clubhouse board. Test rounds are never
  // added, so they can't surface on the public/admin field view.
  if (!isTest && lat != null && lng != null) {
    const ck = `${Number(lat).toFixed(4)},${Number(lng).toFixed(4)}`;
    ctx.waitUntil(catalog(env).fetch("https://do/field/add", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, coordkey: ck, name: cfg.name || cfg.courseName || "", outing: !!cfg.outing }) }).catch(() => {}));
  }
  // P12R3 (review) — a production round at a catalog course with NO location: the golfer gets no map there (nothing can
  // be asked for without a coordinate). The catalog files that as a Mapping Center task from its own record (never from
  // this request's coordinates), counted as golfer demand; it closes when the record has a location.
  if (!isTest && (lat == null || lng == null) && validCourseId(cfg.courseId)) ctx.waitUntil(catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "nolocation", cid: cfg.courseId }) }).catch(() => {}));
  if (lat != null && lng != null && Array.isArray(cfg.course) && cfg.course.length) {
    // WS-CID — bank under the course's immutable identity when the round carries a catalog id (else the WS-G key).
    const ci = courseMapIdent({ courseId: cfg.courseId, layout: cfg.courseLayout, nines: cfg.nines });
    // P12R §1 — warm the shared map ONLY for a production round on a catalog course, and validate it against the
    // CATALOG's scorecard. The round's own course / tee rows come from the client and never reach the shared map.
    if (!isTest) ctx.waitUntil((async () => {
      const idn = ci ? await mapIdentFor(env, lat, lng, ci.cid, ci.layout) : (cfg.courseLayout === "nines" || (Array.isArray(cfg.nines) && cfg.nines.length) ? null : await mapIdentFor(env, lat, lng, null, null, cfg.courseName || null));
      // P12 round 3 — only a course whose shared map could be banked at all is warmed; the name, coordinate, hole count
      // and scorecard all come from the catalog inside loadCourseMap (the round's values are not passed on).
      // GAP1(d) — identity model: the round records which scorecard revision and which map geometry the catalog held for
      // its course when it was created (`mapRef` on the round state; hashes only). Written once, off the request path,
      // for every production round at a course the catalog holds an authoritative record of (a golfer-typed course records
      // nothing); geoSig is null when no map could be had.
      const noteRef = (L: MapLoad | null) => { if (!idn || !idn.auth || idn.sandbox !== false || !validCourseId(idn.cid)) return Promise.resolve(null);
        let geoSig: string | null = null; try { geoSig = L && L.map && L.map.available && Array.isArray(L.map.holes) && L.map.holes.length ? geoSigOf(L.map.holes) : null; } catch { geoSig = null; }
        return stub.fetch("https://do/mapref", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cid: idn.cid, layout: idn.layout || null, cardRev: (L && L.cardRev) || idn.cardRev || null, geoSig, source: L ? L.source : "none", verified: !!(L && L.verified) }) }).catch(() => null); };
      if (!idn || !idn.at || idn.sandbox) { await noteRef(null); return; }
      // GAP1(e) — during a provider outage every round start at the course used to re-ask all five provider endpoints
      // (three Overpass mirrors, then the OSM API twice). The warm-up now honours the provider memo above: one ask per
      // window per course, the catalog still read every time. Nothing new was learned from a memo answer, so nothing
      // is filed for it (the first, real answer already was).
      const neg = await provNegRead(idn);
      const Lw = await loadCourseMap(neg ? depsWithoutProvider(mapDeps(env, ctx), neg) : mapDeps(env, ctx), { lat, lng, wantHoles: 0, course: null, ident: idn });
      if (!neg) await provNegWrite(idn, Lw, env);
      await noteRef(Lw);
      if (!neg || Lw.map?.available) await mcObserve(env, ctx, idn, Lw, "warm", true); // P12R3 — Mapping Center: file what this load found (already off the request path)
    })().catch(() => {}));
  }
  return { code, adminToken, lat, lng }; // LGDASH9 — lat/lng let a league start remember where its course is
}

// P12R3 (review) — holds are enforced by the SERVER for a client that does not say it enforces them itself. The current
// app declares it (hv=1) and receives the full geometry with the hold list, as before. Any other caller (an app shell
// loaded before the hold rules existed, which reads no hold list on a verified map, or none at all) receives the held
// holes with no playable geometry, and every hole when guidance is withheld: there is nothing left to measure from.
// Returns the map to answer with: a COPY when anything is withheld (the loaded map itself is still read after the
// response, by the Mapping Center report).
// WCA — `drawOnly` is a DISPLAY (clubhouse dashboard, TV, spectator course view): what it receives is projected to a
// drawing with no yardage and no distance (worker/displayCourse.ts). A map that is merely not validated yet
// (guidanceWhy "unvalidated") may still be DRAWN there, minus its held holes; a map that cannot be this scorecard or
// that blends several courses is not drawn at all, as before. A golfer's client never passes drawOnly.
/** The map golfers get for a catalog course on these nines, by the same path as /api/holemap, with every held hole empty: what a pin is checked against. */
async function golferMap(env: any, ctx: any, cid: string, layout: string | null): Promise<any | null> {
  const ident = await mapIdentFor(env, NaN, NaN, cid, layout); if (!ident || !ident.at) return null;
  const L = await loadCourseMap(mapDeps(env, ctx), { lat: ident.at[0], lng: ident.at[1], wantHoles: ident.holes || 0, course: null, ident, layoutHint: layout }), map: any = L.map ? JSON.parse(JSON.stringify(L.map)) : null; if (!map?.available) return null;
  stampAssoc(map, L.card, L.verified, { authCard: !!L.card, integ: L.integ, cardRev: L.cardRev, idKey: L.idKey, banked: L.source !== "live" || L.banked }); normalizeHoleMap(map, L.prov);
  return enforceHolds(map, false);
}
function enforceHolds(map: any, capable: boolean, drawOnly = false): any {
  if (capable || !map || !map.available || !Array.isArray(map.holes)) return map;
  const stub = (h: any) => ({ ref: h?.ref, par: h?.par ?? null, tee: null, greenC: null, line: [], fairways: [], rough: [], tees: [], hazards: [], held: true });
  if (map.guidance === "withheld" && !(drawOnly && map.guidanceWhy === "unvalidated")) return { ...map, holes: map.holes.map(stub), serverHeld: "all" };
  const hold = new Set<number>((Array.isArray(map.holdHoles) ? map.holdHoles : []).map(Number)); if (!hold.size) return map;
  return { ...map, holes: map.holes.map((h: any) => (hold.has(Number(h?.ref)) ? stub(h) : h)), serverHeld: [...hold].sort((a, b) => a - b) };
}

// P13 — what the weather code may use. Open-Meteo's free service is non-commercial, so it is off unless WEATHER_MODEL=on.
const wxDeps = (env: Env, ctx: ExecutionContext, request: Request): WxDeps => {
  const c = (caches as any).default, k = (x: string) => new Request(`https://cache/${x}`); let counted = false; // one question about the weather is one use of the budget
  return { fetch: (u, o) => { if (!counted) { counted = true; provCount(env, ctx, request); } return fetch(u, o); }, now: () => Date.now(), model: String((env as any).WEATHER_MODEL || "off") === "on",
    get: async (x) => { try { const r = await c.match(k(x)); return r ? await r.json() : null; } catch { return null; } },
    put: async (x, v, ttl) => { try { await c.put(k(x), Response.json(v, { headers: { "cache-control": `max-age=${ttl}` } })); } catch { /* not cached */ } } };
};
const app = {
  async fetch(request: Request, env0: Env, ctx: ExecutionContext): Promise<Response> {
    // P12R3 (review, SB5) — a test-course round answers the Worker's own internal reads with 403 sandbox-auth. One
    // place decides when such a read may go ahead: only on behalf of a caller whose account credentials check out and
    // who is a tester RIGHT NOW (asked once per request, and only when a round actually refuses). Every route that
    // relays round data (card, geometry, history, spectator, registration, leaderboards) is covered without knowing them.
    let sbxCaller: Promise<boolean> | null = null;
    const sbxAsk = () => (sbxCaller ||= sandboxEligible(env0, request).then((x) => !!x, () => false));
    const g4: Gap4Deps = { listRefusal: (acct, code) => listRefusal(env0, "league", code, acct), accountAuth: (rq) => accountAuth(env0, rq), catalog: () => catalog(env0), profile: (id) => env0.USER_PROFILE.get(env0.USER_PROFILE.idFromName(id)), limited: async (b, required) => (await rateLimited(env0, b, { required })).limited, ip: clientIp(request), later: (p) => ctx.waitUntil(p) };
    // GAP-4a: the same one-retry rule for test-club leagues and Cups (their objects refuse golfer-facing reads the same way).
    let env: Env = env0.GOLF_ROUND ? { ...env0, GOLF_ROUND: sbxScopedNs(env0.GOLF_ROUND, sbxAsk) as any, ...(env0.LEAGUE ? { LEAGUE: sbxScopedNs(env0.LEAGUE, sbxAsk) as any } : {}), ...(env0.CUP_EVENT ? { CUP_EVENT: sbxScopedNs(env0.CUP_EVENT, sbxAsk) as any } : {}) } : env0;
    // P12R3 (review) — internal marker headers are the Worker's own: one sent from outside is removed before any route
    // can forward the request to a Durable Object (defence in depth; the round object also keys on its internal host).
    if (request.headers.has("x-sbx-internal")) { const h = new Headers(request.headers); h.delete("x-sbx-internal"); request = new Request(request, { headers: h }); }
    const url = new URL(request.url);
    const path = url.pathname;
    if ((env as any).TEST_MODE === "1" && (env as any).DO_METER === "1") { const mr = meterRoute(path, request.method); if (mr) return mr; env = meterEnv(env); } // SPECT — bench DO-request meter (TEST_MODE only)

    // Version check: open /api/version in a browser to confirm which build is live.
    if (path === "/api/version") return Response.json({ version: BUILD });

    // TEST-ONLY (env-gated, 404 in production): arm a one-shot interrupted-write fault on a round's next
    // state mutation, for R2-F2 failure-injection tests. Reachable only when TEST_MODE=1 is bound.
    // TEST-ONLY (P12R3): make the catalog's / the test club's identity answers fail, to prove sandbox decisions fail closed.
    if (path === "/api/__test/sbxfault" && request.method === "POST") {
      if ((env as any).TEST_MODE !== "1") return new Response("Not found", { status: 404 });
      const fb = await request.json<any>().catch(() => ({}));
      if ("catalog" in fb) await catalog(env).fetch("https://do/__test_sbxfault", { method: "POST", body: JSON.stringify({ mode: fb.catalog }) });
      if ("org" in fb && env.ORG) await env.ORG.get(env.ORG.idFromName(SANDBOX_ORG_ID)).fetch("https://do/__test_meta_fault", { method: "POST", body: JSON.stringify({ mode: fb.org }) });
      return Response.json({ ok: true });
    }
    { const lg = path.match(/^\/api\/__test\/sbxlegacy\/([A-Za-z0-9]+)$/);
      if (lg) { if ((env as any).TEST_MODE !== "1") return new Response("Not found", { status: 404 }); return env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(lg[1].toUpperCase())).fetch(new Request(`https://do/__test_sbx_legacy${url.search}`, { method: request.method, headers: request.headers })); } }
    const faultM = path.match(/^\/api\/__test\/fault\/([A-Za-z0-9]+)$/);
    if (faultM && request.method === "POST") {
      if ((env as any).TEST_MODE !== "1") return new Response("Not found", { status: 404 });
      const r = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(faultM[1].toUpperCase())).fetch("https://do/reg/__fault", { method: "POST" });
      return Response.json(await r.json(), { status: r.status });
    }

    // Diagnostic: visit /api/diag in a browser to test the AI vision model.
    if (path === "/api/diag" && request.method === "GET") {
      const out: any = { worker: "ok", hasGolfKey: !!env.GOLF_API_KEY, hasAI: !!env.AI };
      const png = [137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,13,73,68,65,84,120,156,99,250,207,0,0,0,3,1,1,0,24,221,141,219,0,0,0,0,73,69,78,68,174,66,96,130];
      try {
        const v: any = await env.AI.run("@cf/meta/llama-3.2-11b-vision-instruct", { image: png, prompt: "Reply with the word OK.", max_tokens: 5 });
        out.visionOk = true; out.visionReply = String(v?.response || "").slice(0, 80);
      } catch (e: any) {
        out.visionOk = false; out.visionError = String(e?.message || e).slice(0, 400);
      }
      return Response.json(out);
    }

    // One-time: visit /api/agree to accept Meta's license through THIS worker's AI binding.
    if (path === "/api/agree" && request.method === "GET") {
      const out: any = {};
      const models: [string, string][] = [
        ["vision", "@cf/meta/llama-3.2-11b-vision-instruct"],
        ["scout", "@cf/meta/llama-4-scout-17b-16e-instruct"],
      ];
      for (const [key, model] of models) {
        try {
          const r: any = await env.AI.run(model, { prompt: "agree", max_tokens: 16 });
          out[key] = { accepted: true, reply: String(r?.response || "").slice(0, 160) };
        } catch (e: any) {
          out[key] = { accepted: false, error: String(e?.message || e).slice(0, 240) };
        }
      }
      return Response.json(out);
    }

    // ---- Search: our catalog first, then the public API ----
    if (path === "/api/courses/canonical" && request.method === "GET") return new Response(await (await catalog(env).fetch(`https://do/canon?ids=${encodeURIComponent(url.searchParams.get("ids") || "")}`)).text(), { headers: { "content-type": "application/json" } }); // P11
    if (path === "/api/courses/search" && request.method === "GET") {
      const q = (url.searchParams.get("q") || "").trim();
      if (q.length < 2) return Response.json({ courses: [] });

      let saved: any[] = [];
      try { saved = (await (await catalog(env).fetch(`https://do/search?q=${encodeURIComponent(q)}`)).json() as any).courses || []; } catch { /* */ }
      // P12 §4 — the test course is offered only to a platform owner / sandbox-club member (server-decided), first
      // in the list and labeled. It is created on that first eligible search if provisioning has not run yet.
      let sandboxHit: any = null;
      if (/test|gs2/i.test(q) && await sandboxEligible(env, request)) {
        try { const sb: any = await (await catalog(env).fetch("https://do/sandboxcourse", { method: "POST", body: JSON.stringify({ ensure: true, q }) })).json(); if (sb?.match && sb.course) sandboxHit = { ...sb.course, source: "saved", sandbox: true, verified: true }; } catch { /* */ }
      }

      // GAP-4f — over the provider budget this search still returns the catalog and anything already cached.
      const sOver = await provOver(env, request); let sCounted = false; const sCount = () => { if (!sCounted) { sCounted = true; provCount(env, ctx, request); } };
      // A service that refuses or cannot be reached is not a service that knows no such course: its answer is never kept, and the golfer is told.
      let sDown = false; const resting = (src: "gc" | "gca") => Date.now() < (searchRest[src] || 0) && (sDown = true, new Response(JSON.stringify({ courses: [] }), { status: 503 }));
      const refused = (src: "gc" | "gca", status: number) => { sDown = true; if ([401, 403, 429].includes(status)) searchRest[src] = Date.now() + 120000; mapMetric(env, ctx, null, `srch_${src}_${status}`); return new Response(JSON.stringify({ courses: [] }), { status: 503 }); };
      const provCached = async (key: string, ttl: number, produce: () => Promise<Response>): Promise<Response> => sOver ? ((await cachedOnly(key)) || (sDown = true, Response.json({ courses: [] }))) : cachedJson(key, ttl, () => { sCount(); return produce(); });
      // GolfCore — primary online source (big coverage + accurate stroke index). Cached 1 day.
      let gc: any[] = [];
      if (env.GOLFCORE_KEY) {
        try {
          const r = await provCached(`https://cache/gcsearch?q=${encodeURIComponent(q.toLowerCase())}`, 86400, async () => {
            const rest = resting("gc"); if (rest) return rest;
            const res = await fetch(`${GOLFCORE}/courses?q=${encodeURIComponent(q)}&limit=10`, { headers: { Authorization: `Bearer ${env.GOLFCORE_KEY}` } }).catch(() => null);
            if (!res?.ok) return refused("gc", res?.status || 0);
            const d: any = await res.json().catch(() => null); if (!d || typeof d !== "object") return refused("gc", 0);
            return Response.json({ courses: (d.courses || []).slice(0, 10).map((c: any) => ({ id: "gc_" + c.slug, name: c.name, where: [c.city, c.region].filter(Boolean).join(", "), lat: c.lat ?? null, lng: c.lng ?? null, saved: false })) });
          });
          gc = ((await r.json()) as any).courses || [];
        } catch { /* */ }
      }

      let online: any[] = [];
      if (env.GOLF_API_KEY) {
        try {
          const r = await provCached(`https://cache/csearch?q=${encodeURIComponent(q.toLowerCase())}`, 86400, async () => {
            const rest = resting("gca"); if (rest) return rest;
            const res = await fetch(`${GOLF_API}/search?search_query=${encodeURIComponent(q)}`, { headers: { Authorization: `Key ${env.GOLF_API_KEY}` } }).catch(() => null);
            if (!res?.ok) return refused("gca", res?.status || 0);
            const d: any = await res.json().catch(() => null); if (!d || typeof d !== "object") return refused("gca", 0);
            return Response.json({ courses: (d.courses || []).slice(0, 10).map(simplifyCourse) });
          });
          online = ((await r.json()) as any).courses || [];
        } catch { /* */ }
      }

      const pool = poolListings(saved, gc, online); // P11-B (worker/providerCards.ts)
      const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const nq = norm(q);
      // Rank by how well the name matches what was typed, so the course the user searched for always
      // surfaces regardless of source and is never cut off by the result limit. Stable within a score,
      // so source order (saved > GolfCore > GolfCourseAPI) breaks ties.
      const score = (c: any) => { const n = norm(c.name); return n === nq ? 4 : n.startsWith(nq) ? 3 : n.includes(nq) ? 2 : 1; };
      const ranked = pool.map((c, i) => ({ c, i, s: score(c) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
      if (sandboxHit) return Response.json({ courses: [{ ...sandboxHit, saved: true }, ...ranked.slice(0, 11)], unconfigured: false }, { headers: { "cache-control": "private, no-store" } });
      return Response.json({ courses: ranked.slice(0, 12), unconfigured: !env.GOLF_API_KEY && !env.GOLFCORE_KEY && saved.length === 0, ...(sDown ? { unavailable: true } : {}) });
    }

    // ---- A course by name on OpenStreetMap: when the golfer asks for it, never while they type (the name service's own rule) ----
    if (path === "/api/courses/map" && request.method === "GET") {
      const q = (url.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 80); if (q.length < 3) return Response.json({ courses: [] });
      const down = () => Response.json({ courses: [], unavailable: true }, { headers: { "cache-control": "no-store" } }), key = `https://cache/osmname/v1/${encodeURIComponent(q.toLowerCase())}`;
      if (await provOver(env, request)) return (await cachedOnly(key)) || down();
      const r = await cachedJson(key, 86400, async () => {
        provCount(env, ctx, request); const out = new Map<string, any>();
        for (const words of osmQueries(q)) { const l = await osmNames(env, "search", { q: words, limit: "20" }); if (!l) return new Response(null, { status: 503 }); for (const p of l) { const h = osmHit(p); if (h && !out.has(h.id)) out.set(h.id, h); } if (out.size) break; }
        return Response.json({ courses: [...out.values()].slice(0, 12) });
      }).catch(() => null);
      return r?.ok ? r : down();
    }

    // ---- Resolve a course location from its name (+ optional town) ----
    // Lets a round that knows the course only by name still get a satellite hole map. Cached inside
    // geocodeCourse, so repeated calls for the same course are cheap and return identical coordinates.
    if (path === "/api/geocode" && request.method === "GET") {
      const name = (url.searchParams.get("name") || "").trim();
      const where = (url.searchParams.get("where") || "").trim();
      if (!name) return Response.json({ lat: null, lng: null });
      try { const g = (await geocodeWithDebug(env, name, where, { noProvider: await provOver(env, request), onProvider: () => provCount(env, ctx, request) })).coords; return Response.json({ lat: g?.lat ?? null, lng: g?.lng ?? null }); } // GAP-4f
      catch { return Response.json({ lat: null, lng: null }); }
    }

    // ---- Nearest saved course to a GPS fix (Quick round) ----
    if (path === "/api/courses/near" && request.method === "GET") {
      const lat = url.searchParams.get("lat") || "", lng = url.searchParams.get("lng") || "";
      const r = await catalog(env).fetch(`https://do/near?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`);
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
    }

    // ---- Nearby saved courses, sorted by distance (Start tab suggestions) ----
    if (path === "/api/courses/nearby" && request.method === "GET") {
      const latN = parseFloat(url.searchParams.get("lat") || ""), lngN = parseFloat(url.searchParams.get("lng") || "");
      const nN = Math.min(Math.max(parseInt(url.searchParams.get("n") || "8") || 8, 1), 12);
      if (!isFinite(latN) || !isFinite(lngN)) return Response.json({ courses: [] });
      // Courses already in our catalog (instant, free).
      let local: any[] = [];
      try { local = (((await (await catalog(env).fetch(`https://do/nearby?lat=${latN}&lng=${lngN}&n=12`)).json()) as any).courses) || []; } catch { /* */ }
      // GolfCore nearby discovery — so a course nobody has played still shows by GPS. Cached 7 days per
      // ~17mi cell (query is centered on the cell, not the player) so it costs ~1 GolfCore call per region
      // per week, far under the free 500/month quota. Errors/quota return 503 so they're never cached.
      let gc: any[] = [];
      if (env.GOLFCORE_KEY) {
        try {
          const cLat = (Math.round(latN / 0.25) * 0.25).toFixed(2), cLng = (Math.round(lngN / 0.25) * 0.25).toFixed(2);
          const resp = await cachedJson(`https://cache/gcnear/${cLat},${cLng}`, 604800, async () => {
            const res = await fetch(`${GOLFCORE}/courses?near=${cLat},${cLng}&radius=25&limit=50`, { headers: { Authorization: `Bearer ${env.GOLFCORE_KEY}` } });
            if (!res.ok) return new Response(JSON.stringify({ courses: [] }), { status: 503, headers: { "content-type": "application/json" } });
            const d: any = await res.json();
            const list = (d.courses || []).map((c: any) => ({ id: "gc_" + c.slug, name: c.name, where: [c.city, c.region].filter(Boolean).join(", "), lat: c.lat ?? null, lng: c.lng ?? null }));
            return Response.json({ courses: list });
          });
          gc = ((await resp.json()) as any).courses || [];
        } catch { /* */ }
      }
      // Merge: catalog first (prefer a played/saved course), then GolfCore, deduped by name. Distance is
      // recomputed from the golfer's actual position so sorting is exact regardless of source.
      const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const seen = new Set<string>(local.map((c: any) => norm(c.name)));
      const merged: any[] = [...local];
      for (const c of gc) {
        const k = norm(c.name);
        if (!k || seen.has(k) || c.lat == null || c.lng == null) continue;
        seen.add(k);
        merged.push({ ...c, saved: false, distance: Math.round(hmHav([latN, lngN], [c.lat, c.lng])) });
      }
      merged.sort((a, b) => (a.distance ?? 1e12) - (b.distance ?? 1e12));
      return Response.json({ courses: merged.slice(0, nN) });
    }

    // ---- P3: identify a course from a scanned scorecard's printed text ----
    // Matches the scan's signature (name / town / par row / per-tee yardage rows / rating-slope) against the
    // SAVED catalog only — no provider API call, no new cost. Returns ranked candidates with confidence and a
    // decision (confident / ambiguous / none). The client always asks the golfer to confirm.
    if (path === "/api/courses/identify" && request.method === "POST") {
      if ((await rateLimited(env, [{ key: "ident:ip:" + clientIp(request), windowMs: 600000, max: 120 }], { required: false })).limited) return Response.json({ error: "rate-limited" }, { status: 429 });
      const b = await request.json<any>().catch(() => null);
      const holes = Number(b?.holes) === 9 ? 9 : 18;
      const sig = sanitizePrinted(b?.signature || b, holes);
      if (!sig) return Response.json({ status: "none", candidates: [] });
      const tokens = candidateTokens(sig);
      let cands: any[] = [];
      try { cands = (((await (await catalog(env).fetch("https://do/candidates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tokens }) })).json()) as any).courses) || []; } catch { /* */ }
      const d = decide(rankCandidates(sig, cands));
      return Response.json({ status: d.status, candidates: d.candidates, signature: sig });
    }

    // A golfer adding a course from a photo is gone (course authority). An installed older app that still asks is told plainly, and saves the round without it.
    if (path === "/api/courses/contribute" && request.method === "POST") return Response.json({ ok: false, error: "not-open", message: "GS2 adds courses itself. Your round is saved without it." }, { status: 403, headers: { "cache-control": "no-store" } });
    // A golfer picked a course GS2 has no scorecard for: one task for it, however many ask (worker/mapCenter.ts mcMissing). A name and a place, never a card and never who asked.
    if (path === "/api/courses/wanted" && request.method === "POST") {
      if ((await rateLimited(env, [{ key: "wanted:ip:" + clientIp(request), windowMs: 3600000, max: 20 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429 });
      const b = await request.json<any>().catch(() => null), name = String(b?.name || "").trim().slice(0, 120), v = validLatLng(b?.lat, b?.lng); if (name.length < 3) return Response.json({ ok: false, error: "bad-request" }, { status: 400 });
      if (normEnv(b.env) !== "test" && !looksSandbox({ courseName: name, lat: v?.lat, lng: v?.lng })) ctx.waitUntil(catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "missing", name, where: String(b.where || "").slice(0, 80), lat: v ? v.lat : null, lng: v ? v.lng : null, cid: validCourseId(b.id) ? b.id : null }) }).catch(() => {}));
      return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
    }

    // ---- Course detail ----
    const cm = path.match(/^\/api\/courses\/([A-Za-z0-9_-]+)$/);
    if (cm && request.method === "GET") {
      const id = cm[1];
      if (id.startsWith("gc_")) {
        // GolfCore scorecard course. Slug is everything after the gc_ prefix.
        const slug = id.slice(3);
        if (!env.GOLFCORE_KEY) return new Response("Not configured", { status: 503 });
        return cachedJson(`https://cache/gc/v3/${slug}`  /* P11-A: all layouts */, 31536000, async () => {
          let status = 0;
          for (let attempt = 0; attempt < 3; attempt++) {
            const r = await fetch(`${GOLFCORE}/courses/${encodeURIComponent(slug)}`, { headers: { Authorization: `Bearer ${env.GOLFCORE_KEY}` } });
            if (r.ok) {
              // P11-6 — same validation as GolfCourseAPI: an invalid body, a changed schema, no layouts or no usable holes is
              // an upstream error (502), never a year-cached empty course.
              const d: any = await r.json().catch(() => null);
              const gcb = d && typeof d === "object" ? (d.course && typeof d.course === "object" ? d.course : d) : null;
              if (!gcb || !Array.isArray(gcb.layouts)) return Response.json({ error: "upstream-schema" }, { status: 502 });
              const course: any = gcToHoles(gcb);
              if (!course.holes.length || !course.tees.length) return Response.json({ error: "upstream-no-holes", name: course.name || null }, { status: 502 });
              let coordSrc = course.lat != null && course.lng != null ? "provider" : null; // P11-5
              // Self-heal coords: GolfCore often lacks them, so geocode by name once (same as a round
              // does on create) so Cups and rounds alike can show the satellite hole view.
              if ((course.lat == null || course.lng == null) && course.name) {
                try { const g = await geocodeCourse(env, course.name, course.where || ""); if (g) { course.lat = g.lat; course.lng = g.lng; coordSrc = "geocode"; } } catch { /* */ }
              }
              // Bank it into the catalog so it's served from there forever after — no more API calls.
              if (Array.isArray(course.holes) && course.holes.length) {
                ctx.waitUntil(catalog(env).fetch("https://do/upsert", { method: "POST", headers: { "content-type": "application/json" },
                  body: JSON.stringify({ name: course.name, where: course.where || "", lat: course.lat ?? null, lng: course.lng ?? null, holes: course.holes, tees: course.tees || null, defaultTee: course.defaultTee || null, coordSrc, ext: { golfcore: String(slug) }, source: "provider" }) }).catch(() => {}));
              }
              return Response.json(course);
            }
            status = r.status;
            if (r.status !== 429 && r.status < 500) break; // 404/400 is a real miss — don't retry
            await sleep(400 * (attempt + 1)); // transient: back off and retry
          }
          return Response.json({ error: "upstream", status }, { status: status || 502 });
        });
      }
      if (OSM_ID.test(id)) return osmCourse(env, ctx, request, id);
      if (id.startsWith("c_")) {
        // P12R §3 — the test course's card by direct id: eligible accounts only; everyone else gets "not found".
        // (Fail closed: if the catalog cannot say whether this id is the test course, nothing is returned.)
        const sbf = await sandboxFlag(env, id);
        if (sbf === null) return Response.json({ error: "unavailable" }, { status: 503 });
        const sbOk = sbf ? !!(await sandboxEligible(env, request)) : false;
        if (sbf && !sbOk) return Response.json({ error: "not-found" }, { status: 404 });
        const r = await catalog(env).fetch(`https://do/get?id=${encodeURIComponent(id)}`);
        if (!r.ok) return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
        const c: any = await r.json().catch(() => null);
        // P12R3 — the record itself says whether it is the test course (an alias or merged id resolves to it): a body
        // that does not say, or says yes to a caller not cleared above, is never returned.
        if (!c || typeof c !== "object" || typeof c.sandbox !== "boolean") return Response.json({ error: "unavailable" }, { status: 503 });
        if (c.sandbox && !sbOk && !(await sandboxEligible(env, request))) return Response.json({ error: "not-found" }, { status: 404 });
        if (c.sandbox) { delete c.sandbox; return Response.json(c, { headers: { "cache-control": "private, no-store" } }); }
        delete c.sandbox;
        // Self-heal: a scanned course with no coords gets geocoded once so its rounds can show a map.
        if ((c.lat == null || c.lng == null) && c.name) {
          // P11-D: coordinates are never borrowed from a name match; only a geocoder result is stored.
          let g: { lat: number; lng: number } | null = null;
          if (!g) g = await geocodeCourse(env, c.name, c.where || "");
          if (g) {
            c.lat = g.lat; c.lng = g.lng;
            await catalog(env).fetch("https://do/setcoords", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, lat: g.lat, lng: g.lng, src: "geocode" }) });
          }
        }
        return Response.json(c);
      }
      // P11: GolfCourseAPI ids were numeric and are now short alphanumeric codes (e.g. "t5qtw9te").
      // Accepting digits only made every provider search result 404 ("no scorecard") on the detail call.
      if (/^[A-Za-z0-9]{1,32}$/.test(id)) {
        if (!env.GOLF_API_KEY) return new Response("Not configured", { status: 503 });
        return cachedJson(`https://cache/course/v5/${id}`  /* P11-A: v4 held defaulted pars / estimated SI */, 31536000, async () => {
          let status = 0;
          for (let attempt = 0; attempt < 3; attempt++) {
            const r = await fetch(`${GOLF_API}/courses/${id}`, { headers: { Authorization: `Key ${env.GOLF_API_KEY}` } });
            if (r.ok) {
              // P11-A — an invalid body or a changed schema (no course / no tee holes) is an upstream error, never a
              // year-cached empty course.
              const d: any = await r.json().catch(() => null);
              if (!d || typeof d.course !== "object" || !d.course) return Response.json({ error: "upstream-schema" }, { status: 502 });
              const course: any = courseToHoles(d.course);
              if (!course.holes.length) return Response.json({ error: "upstream-no-holes", name: course.name || null }, { status: 502 });
              let coordSrc = course.lat != null && course.lng != null ? "provider" : null; // P11-5
              if ((course.lat == null || course.lng == null) && course.name) {
                try { const g = await geocodeCourse(env, course.name, course.where || ""); if (g) { course.lat = g.lat; course.lng = g.lng; coordSrc = "geocode"; } } catch { /* */ }
              }
              // Bank it into the catalog so it's served from there forever after — no more API calls
              // for this course, for anyone. This is what keeps the daily API quota from blocking people.
              if (Array.isArray(course.holes) && course.holes.length) {
                ctx.waitUntil(catalog(env).fetch("https://do/upsert", { method: "POST", headers: { "content-type": "application/json" },
                  body: JSON.stringify({ name: course.name, where: course.where || "", lat: course.lat ?? null, lng: course.lng ?? null, holes: course.holes, tees: course.tees || null, defaultTee: course.defaultTee || null, coordSrc, ext: { gca: String(id) }, source: "provider" }) }).catch(() => {}));
              }
              return Response.json(course);
            }
            status = r.status;
            if (r.status !== 429 && r.status < 500) break; // 404/400 is a real miss — don't retry
            await sleep(400 * (attempt + 1)); // transient (rate-limit blip / 5xx): back off and retry
          }
          return Response.json({ error: "upstream", status }, { status: status || 502 });
        });
      }
      return new Response("Not found", { status: 404 });
    }

    // ---- Scan a scorecard photo with Cloudflare AI ----
    // Reading a picture of a course's scorecard is for those who keep the course: /api/admin/courses/scan and /api/org/<club>/course-data/<course>/scan. An older
    // installed app that still offers it to a golfer is refused, and the golfer types the numbers for that round. A finished card for History is /api/scorecard/scan.
    if (path === "/api/courses/scan") return Response.json({ error: "not-open" }, { status: 403, headers: { "cache-control": "no-store" } });

    // B5 — completed-scorecard import: read the HANDWRITTEN per-player hole scores from a photo of a finished
    // card. Reuses the SAME Workers AI vision models as the course scanner (no new paid service). Returns a
    // score-only result; the client (scorecardImport.ts) flags unreadable cells, recomputes totals
    // independently, and never fabricates a score. Handwriting accuracy is a real-photo acceptance gate.
    if (path === "/api/scorecard/scan" && request.method === "POST") {
      try {
        // P0 live-deploy safety: bound AI cost + abuse. Per-IP rate limit (AI calls are the cost driver) and
        // a hard upload-size cap; the vision fallback is already bounded to 3 models per request.
        if ((await rateLimited(env, [
          { key: "scan:ip:" + clientIp(request), windowMs: 600000, max: 40 },
          { key: "scan:global", windowMs: 600000, max: 600 },
        ], { required: true })).limited) return Response.json({ error: "rate-limited" }, { status: 429 });
        const SCAN_MAX_BYTES = 8 * 1024 * 1024;
        const clen = Number(request.headers.get("content-length") || 0);
        if (clen && clen > SCAN_MAX_BYTES) return Response.json({ error: "too-large" }, { status: 413 });
        const holes = url.searchParams.get("holes") === "9" ? 9 : 18;
        const buf = await request.arrayBuffer();
        if (buf.byteLength > SCAN_MAX_BYTES) return Response.json({ error: "too-large" }, { status: 413 });
        if (buf.byteLength < 100) return Response.json({ error: "unreadable" }, { status: 422 });
        const bytes = new Uint8Array(buf);
        if (url.searchParams.get("kind") === "sim") return await scanSimCard(env.AI, bytes); // simulator card: same limits, its own reader
        const image = [...bytes];
        let bin = ""; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const dataUrl = `data:image/jpeg;base64,${btoa(bin)}`;
        const prompt =
          `You read COMPLETED golf scorecards with HANDWRITTEN scores. Return STRICT JSON only — no prose, no code fences — in exactly this shape: ` +
          `{"course":"<course name or empty>","players":[{"name":"<player name>","scores":[${holes} numbers]}]}. ` +
          `Each player is one row; "scores" are that player's gross strokes for holes 1 to ${holes} in order. ` +
          `Read left to right, ${holes === 18 ? "front nine then back nine" : "holes 1 to 9"}. Ignore OUT, IN, TOTAL, HANDICAP/NET and PAR rows — give only the real per-hole strokes. ` +
          `If a handwritten digit is unreadable or blank, use 0 for that hole (do NOT guess). Return every player row you can see. ` +
          `ALSO, only from PRINTED text on the card (never handwriting), fill "printed": {"course":"<printed course name>","city":"<printed town/city or empty>","par":[${holes} numbers],"handicap":[${holes} numbers],"rows":<how many yardage rows are printed on the card>,"tees":[{"name":"<tee colour/name>","yards":[${holes} numbers],"rating":<number or 0>,"slope":<number or 0>}]} — one tee entry per printed yardage row. Use 0 for anything not printed or unreadable. Return only the JSON.`;
        const schema = { type: "object", properties: {
          course: { type: "string" },
          players: { type: "array", items: { type: "object", properties: { name: { type: "string" }, scores: { type: "array", items: { type: "number" } } }, required: ["name", "scores"] } },
          printed: { type: "object", properties: { course: { type: "string" }, city: { type: "string" }, rows: { type: "number" }, par: { type: "array", items: { type: "number" } }, handicap: { type: "array", items: { type: "number" } },
            tees: { type: "array", items: { type: "object", properties: { name: { type: "string" }, yards: { type: "array", items: { type: "number" } }, rating: { type: "number" }, slope: { type: "number" } } } } } },
        }, required: ["players"] };
        const asText = (resp: any) => (typeof resp === "string" ? resp : resp ? JSON.stringify(resp) : "");
        const runScout = async () => asText((await env.AI.run("@cf/meta/llama-4-scout-17b-16e-instruct", { messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: dataUrl } }] }], max_tokens: 2400, temperature: 0.1, guided_json: schema }) as any)?.response);
        const runMoon = async () => asText((await env.AI.run("@cf/moondream/moondream3.1-9B-A2B", { task: "query", image: dataUrl, question: prompt, max_tokens: 2400, temperature: 0.1 }) as any)?.answer);
        const runSmall = async () => asText((await env.AI.run("@cf/meta/llama-3.2-11b-vision-instruct", { image, prompt }) as any)?.response);
        // Normalize one reply; score by how many plausible cells were read (best-of across models).
        // WS-G: the reply normalisation lives in src/lib/scorecardImport.ts (visionReplyToScan) so the scorecard
        // test corpus exercises exactly this code.
        const build = (parsed: any) => visionReplyToScan(parsed, holes);
        let best: any = null;
        const target = holes * 0.8;
        for (const run of [runScout, runMoon, runSmall]) {
          let text = ""; try { text = await run(); } catch { continue; }
          const r = build(extractJson(text));
          if (r && (!best || r.score > best.score)) best = r;
          if (best && best.score >= target) break;
        }
        if (!best || best.score === 0) return Response.json({ error: "unreadable" }, { status: 422 });
        return Response.json(best.payload);
      } catch (e: any) {
        return Response.json({ error: "failed", detail: String(e?.message || e).slice(0, 300) }, { status: 500 });
      }
    }

    // ---- Admin (gated by the ADMIN_KEY secret set in the Cloudflare dashboard) ----
    if (path.startsWith("/api/admin/")) {
      // P12R3 — the ONE gate: shared key (unchanged by default), or an account's admin session when enabled.
      const adm = await adminGate(env, request, ctx, path);
      if (adm instanceof Response) return adm;
      const admBy = (legacy: string) => (adm.legacy ? legacy : adm.actor); // audit actor; the unchanged key mode keeps its old text
      // P12R3 (review) — a `by` the CLIENT names is honoured only in the fully unchanged configuration (shared key,
      // account administration off), and never when it is shaped like a server-made identity ("acct:", "admin-key:",
      // "recovery-key:", "system"). With account administration on, the key holder is recorded as the key, so it cannot
      // write audit rows that read as a named administrator's.
      const clientBy = (raw: unknown, dflt: string, max: number) => { if (!adm.legacy || adminCfg(env).accounts) return adm.actor; const v = String(raw || "").trim().slice(0, max); return !v || /^(acct|admin-key|recovery-key|system)\b\s*:?/i.test(v) ? dflt : v; };
      { const r = await handleAdministrators(path, request, env, adm); if (r) return r; }
      { const r = await handleIssuesAdmin(path, request, g4, adm.actor); if (r) return r; } // P16: issues (owner only)
      { const r = await handleGap4Admin(path, request, g4, adm.actor); if (r) return r; } // GAP-4g/i/f: deletion requests, course claims, security log (owner only)
      { const r = await handleStoreAdmin(path, request, env as any); if (r) return r; } // STORE2 — storage release registry / downgrade drain
      // P12 final (H) — read-only operational health: counts, queue sizes, provider outcomes, request/error counts.
      if (path === "/api/admin/health" && request.method === "GET") {
        const r = await catalog(env).fetch("https://do/opshealth");
        const d: any = await r.json().catch(() => null);
        if (!d || !d.ok) return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
        const cfgH = adminCfg(env);
        return Response.json({ ...d, build: BUILD, config: { courseManagement: env.COURSE_MGMT === "ga" ? "ga" : env.COURSE_MGMT === "pilot" ? "pilot" : "off", adminAccounts: cfgH.accounts, adminKeyMode: cfgH.keyMode, storeJournal: journalEnabled(env as any), containment: (env as any).CONTAINMENT === "1", rateLimiter: !!env.RATE_LIMIT, opsMetrics: opsOn(env) } }, { headers: { "cache-control": "no-store" } });
      }
      // P12 final (H) — the activation preflight for account administration (owner only; read-only). Answers in every
      // configuration, so it can be read with the shared key BEFORE any switch is changed. See ADMIN_ACTIVATION_RUNBOOK.md.
      if (path === "/api/admin/readiness" && request.method === "GET") {
        const d: any = await adminAuthCall(env, { op: "readiness" });
        if (!d || !d.ok) return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
        const owners = await Promise.all((d.bootstrapOwners as string[]).slice(0, 20).map(async (id) => {
          let exists = false; try { exists = !!((await (await env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id)).fetch("https://do/ident")).json()) as any)?.exists; } catch { /* reads as not found */ }
          return { account: id, exists };
        }));
        const real = owners.filter((o) => o.exists).length, able = real + Number(d.storedOwners || 0);
        const viaAccount = adm.kind === "account" && adm.role === "owner";
        const checks = [
          { id: "key-configured", pass: d.keyMode !== "none", detail: d.keyMode !== "none" ? "ADMIN_KEY is set." : "ADMIN_KEY is not set. It must stay set in every mode (links and claim cards are derived from it)." },
          { id: "owners-listed", pass: owners.length > 0, detail: owners.length ? `PLATFORM_OWNERS lists ${owners.length} account id(s).` : "PLATFORM_OWNERS is empty: nobody could sign in as an owner." },
          { id: "owners-exist", pass: owners.length > 0 && real === owners.length, detail: owners.length === 0 ? "No owner ids to check." : real === owners.length ? "Every listed id is a real GS2 account." : `${owners.length - real} listed id(s) are not GS2 accounts (check for a typing mistake).` },
          { id: "accounts-on", pass: !!d.accounts, detail: d.accounts ? "ADMIN_ACCOUNTS is on." : "ADMIN_ACCOUNTS is not on: account sign-in is not available yet." },
          { id: "owner-session-proven", pass: viaAccount, detail: viaAccount ? "This check was read with an owner's own admin session, so account sign-in works for this owner." : "This check was read with the shared password. Read it again from Course Data Admin signed in as an owner before switching the password off." },
          { id: "second-owner", pass: able >= 2, detail: able >= 2 ? `${able} owners can sign in.` : "Only one owner can sign in. A second owner is recommended before the password is switched off." },
        ];
        const safe = {
          enableAccounts: d.keyMode !== "none" && real > 0,
          keyRecovery: !!d.accounts && d.keyMode !== "none" && able > 0,
          keyOff: !!d.accounts && able > 0 && viaAccount,
        };
        return Response.json({ ok: true, readOnly: true, accounts: !!d.accounts, keyMode: d.keyMode, sessionTtlS: d.sessionTtlS, readWith: adm.kind, bootstrapOwners: owners, storedOwners: d.storedOwners, storedDataAdmins: d.storedDataAdmins, ownersAbleToSignIn: able, checks, safe,
          recovery: "If nobody can open administration: in the Cloudflare dashboard set ADMIN_KEY_MODE=recovery (or remove it). The shared password then works again with owner rights and is recorded as recovery-key." }, { headers: { "cache-control": "no-store" } });
      }
      // P12 final (H) — entitlement overrides (owner only). GET lists features, plans, overrides and their audit rows;
      // POST {action:"set"|"clear", subject:"acct:<id>"|"org:<id>", feature, granted, reason} is audited with the actor.
      if (path === "/api/admin/entitlements") {
        const hdrE = { "content-type": "application/json", "cache-control": "no-store" };
        if (request.method === "GET") { const r = await catalog(env).fetch("https://do/entitle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "list" }) }); return new Response(await r.text(), { status: r.status, headers: hdrE }); }
        if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
        const b = await request.json<any>().catch(() => ({}));
        const action = b.action === "set" ? "set" : b.action === "clear" ? "clear" : "";
        if (!action) return Response.json({ ok: false, error: "bad-action" }, { status: 400 });
        // The test club is never suspended from here: it is the owner's own sandbox and its isolation rules live elsewhere.
        if (String(b.subject || "") === "org:" + SANDBOX_ORG_ID) return Response.json({ ok: false, error: "sandbox-subject", message: "The test club's entitlements are not changed here." }, { status: 400 });
        const r = await catalog(env).fetch("https://do/entitle", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: action, subject: b.subject, feature: b.feature, granted: b.granted, reason: b.reason, by: adm.actor }) });
        return new Response(await r.text(), { status: r.status, headers: hdrE });
      }
      // Reset a user's password (the interim recovery path until self-serve email reset is wired up).
      if (path === "/api/admin/account-reset" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const uname = normUser(b.username);
        const password = String(b.newPassword || "");
        if (!USERNAME_RE.test(uname) || password.length < 6) return Response.json({ ok: false, error: "Need a valid username and a 6+ character password." });
        const rec: any = await (await credStub(env, uname).fetch("https://do/record")).json();
        if (!rec.exists) return Response.json({ ok: false, error: "No account with that username." });
        const { hash, salt, pwVer } = await hashPassword(password);
        const r = await credStub(env, uname).fetch("https://do/setpw", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ admin: true, pwHash: hash, pwSalt: salt, pwVer }) });
        const d: any = await r.json();
        return Response.json(d.ok ? { ok: true } : { ok: false, error: "Reset failed." });
      }
      // Ensure the permanent sandbox org "GSS Test Golf Club" (env=test), owned by the given account.
      // Uses the SAME Organization infrastructure as real customers; platform-admin gated.
      if (path === "/api/admin/test-org" && request.method === "POST") {
        if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
        const b = await request.json<any>().catch(() => ({}));
        const owner = String(b.ownerAccountId || "");
        if (!owner) return Response.json({ ok: false, error: "ownerAccountId required" });
        const orgId = "gss-test-club";
        const r: any = await (await env.ORG.get(env.ORG.idFromName(orgId)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId, name: "GSS Test Golf Club", ownerAccountId: owner, env: normEnv("test"), plan: "free" }) })).json();
        return Response.json({ ok: true, orgId, created: !r.already });
      }
      if (path === "/api/admin/stats" && request.method === "GET") {
        const r = await catalog(env).fetch("https://do/stats");
        return new Response(await r.text(), { headers: { "content-type": "application/json" } });
      }
      if (path === "/api/admin/stats/reset" && request.method === "POST") {
        const r = await catalog(env).fetch("https://do/resetstats", { method: "POST" });
        return new Response(await r.text(), { headers: { "content-type": "application/json" } });
      }
      if (path === "/api/admin/courses" && request.method === "GET") {
        const r = await catalog(env).fetch("https://do/list");
        return new Response(await r.text(), { headers: { "content-type": "application/json" } });
      }
      // P3 — course QA (course-management tooling, never the golfer's playing UI): structural card QA +
      // card-vs-map per hole for a tee, from the STORED catalog record and the SAVED hole map (live OSM only
      // when ?live=1). Read-only: it never changes the card, the map or any played snapshot.
      if (path === "/api/admin/courses/qa" && request.method === "GET") return courseQa(env, url.searchParams.get("id") || "", url.searchParams.get("tee"), url.searchParams.get("live") === "1");
      if (path === "/api/admin/courses/scan" && request.method === "POST") return readCourseCard(env, request, ctx);
      if (path === "/api/admin/courses/access") return handleCourseAccessAdmin(request, { catalog: (p, b) => catalog(env).fetch(`https://do/${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }) }, adm.actor); // which clubs may change this course (worker/courseAccess.ts)
      // WS-G — course QA: confirm or assign the mapped tee box for one card tee on one hole (or clear it). The
      // coordinate is taken from the SAVED map (a box centroid, or the hole line's start for box -1) — never from
      // the request and never computed from a yardage. Verified card data and played snapshots are untouched.
      if (path === "/api/admin/courses/teeassoc" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(String(b.id || ""))}`)).json().catch(() => ({ found: false }));
        if (!rec || !rec.found) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
        if (rec.lat == null || rec.lng == null) return Response.json({ ok: false, error: "no-location" });
        const tee = String(b.tee || ""), holeNum = Number(b.hole);
        if (!(rec.tees || []).some((t: any) => t.name === tee) || !Number.isInteger(holeNum)) return Response.json({ ok: false, error: "bad-input" });
        const mk = mapKeysFor(Number(rec.lat), Number(rec.lng), rec.name, (rec.holes || []).length, true, validCourseId(rec.id) ? { cid: rec.id, layout: null } : null); // WS-CID
        let c: number[] | null = null, box: number | null = null;
        if (!b.clear) {
          const sm: any = await (await catalog(env).fetch(`https://do/getmap?${mk.q}`)).json().catch(() => null);
          const mh = sm && sm.found && Array.isArray(sm.map?.holes) ? sm.map.holes.find((h: any) => Number(h?.ref) === holeNum) : null;
          if (!mh) return Response.json({ ok: false, error: sm && sm.found ? "hole-not-mapped" : "no-saved-map" });
          const bx = teeBoxes(mh).find((x) => x.idx === Number(b.box));
          if (!bx) return Response.json({ ok: false, error: "bad-box" });
          c = bx.c; box = bx.idx;
        }
        const r: any = await (await catalog(env).fetch("https://do/setteeassoc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coordkey: mk.key, ...mk.body, holeNum, tee, c, box, clear: !!b.clear, by: adm.actor }) })).json();
        return Response.json(r);
      }
      // WS-CID — course QA: explicitly assign an earlier name-keyed / coordinate-keyed saved map to this catalog course
      // (used when the automatic copy refused it as ambiguous, e.g. two catalog rows of the same name at one facility).
      // Copy only: the earlier row is never changed, and an existing id-keyed map is never overwritten.
      // LGCID: explicit identity confirmation. The admin picks the earlier map (sourceKey, one of the candidates near the
      // course) and the target layout, and must send the exact sentence "This map is <Course> (<layout>)" plus who they
      // are; a verified (or any) existing id map is never overwritten; every attempt is audited in the catalog.
      if (path === "/api/admin/courses/claimmap" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(String(b.id || ""))}`)).json().catch(() => ({ found: false }));
        if (!rec || !rec.found || !validCourseId(rec.id)) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
        if (rec.lat == null || rec.lng == null) return Response.json({ ok: false, error: "no-location" });
        const layout = b.layout ? String(b.layout) : null;
        if (layout && !validLayout(layout)) return Response.json({ ok: false, error: "bad-layout" });
        const lay = courseLayouts(rec.holes).find((x) => x.layout === layout);
        if (!lay) return Response.json({ ok: false, error: "bad-layout", message: "That layout isn't one of this course's." });
        const mk = mapKeysFor(Number(rec.lat), Number(rec.lng), rec.name, (rec.holes || []).length, true, { cid: rec.id, layout });
        let source = b.source === "name" ? scopedMapKey(Number(rec.lat), Number(rec.lng), String(b.name || rec.name)) : mk.legacy;
        if (b.sourceKey) {
          source = String(b.sourceKey).slice(0, 160);
          const [la, ln] = source.split("|")[0].split(",").map(Number);
          if (source.startsWith("cid:") || !Number.isFinite(la) || !Number.isFinite(ln) || haversineMeters(Number(rec.lat), Number(rec.lng), la, ln) > 1500)
            return Response.json({ ok: false, error: "bad-source", message: "Pick one of the earlier maps listed for this course." });
        }
        const by = clientBy(b.by, "", 60); // P12R3: an account session / recovery key is its own audit identity
        const doClaim = async (extra: any) => (await catalog(env).fetch("https://do/claimmap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: mk.key, source, by: by || "admin", ...extra }) })).json() as Promise<any>;
        // Refuse over an existing id map before asking for confirmation (audited).
        const pre = await doClaim({ check: true });
        if (!pre.ok) return Response.json({ ...pre, message: pre.error === "verified-exists" ? `${rec.name} (${lay.label}) already has a verified map (v${pre.existing?.version || 1}). A verified map is never replaced; nothing was copied.` : `${rec.name} (${lay.label}) already has its own map (v${pre.existing?.version || 1}); an assignment never overwrites it. Nothing was copied.` });
        const expected = claimConfirmText(String(rec.name || ""), lay.label);
        if (String(b.confirm || "").trim() !== expected) return Response.json({ ok: false, error: "confirm-required", expected, message: `Type "${expected}" to confirm which course and layout this map belongs to.` }, { status: 400 });
        const r: any = await doClaim({ confirm: expected, note: b.note ? String(b.note).slice(0, 120) : "" });
        return Response.json(r);
      }
      // LGCID — course QA: earlier maps near this course that could be assigned to one of its layouts, with provenance and
      // why the automatic copy refused each; the layout's current id map (if any) and the assignment history.
      if (path === "/api/admin/courses/mapcandidates" && request.method === "GET") {
        const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(url.searchParams.get("id") || "")}`)).json().catch(() => ({ found: false }));
        if (!rec || !rec.found || !validCourseId(rec.id)) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
        if (rec.lat == null || rec.lng == null) return Response.json({ ok: false, error: "no-location" });
        const layouts = courseLayouts(rec.holes);
        const layout = url.searchParams.get("layout") || null;
        const lay = layouts.find((x) => x.layout === layout); if (!lay) return Response.json({ ok: false, error: "bad-layout" });
        const key = idMapKey({ cid: rec.id, layout });
        const r: any = await (await catalog(env).fetch("https://do/mapcandidates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key, lat: Number(rec.lat), lng: Number(rec.lng), wantHoles: layout ? 18 : (rec.holes || []).length }) })).json();
        return Response.json({ ...r, course: { id: rec.id, name: rec.name, where: rec.where, lat: rec.lat, lng: rec.lng, holes: (rec.holes || []).length }, layouts, layout, layoutLabel: lay.label, confirmText: claimConfirmText(String(rec.name || ""), lay.label) });
      }
      // P11 §4 — universal course mapper (admin): any catalog course, any physical layout. mapview reads the course, its
      // layouts and the saved map for the chosen layout (never generates; the mapper calls POST /api/holemap, the same
      // path rounds use, to discover OSM geometry and save it). mapedit applies audited tee / green placements and
      // verification to the SAVED map of that course + layout.
      // ---- P12 §3 — Course Data Admin workspace (platform administration; admin key enforced above for /api/admin/*) ----
      if (path === "/api/admin/courses/suggestions" && request.method === "GET") { const k = url.searchParams.get("key"), sc = url.searchParams.get("cid"); return new Response(await (await catalog(env).fetch(`https://do/suggestions${k ? `?key=${encodeURIComponent(k)}` : sc ? `?cid=${encodeURIComponent(sc)}` : ""}`)).text(), { headers: { "content-type": "application/json" } }); }
      if (path === "/api/admin/courses/suggestion" && request.method === "POST") { const b = await request.json<any>().catch(() => ({})); const r = await catalog(env).fetch("https://do/suggestion", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: b.id, action: b.action, reason: b.reason, acceptStale: b.acceptStale === true, cardRev: b.cardRev ?? null, geoSig: b.geoSig ?? null, evidence: typeof b.evidence === "string" ? b.evidence : "", geoOverride: typeof b.geoOverride === "string" ? b.geoOverride : "", by: clientBy(b.by, "admin", 80) }) }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } }); }
      if (path === "/api/admin/courses/dashboard" && request.method === "GET") return new Response(await (await catalog(env).fetch("https://do/admindash")).text(), { headers: { "content-type": "application/json" } });
      // One search for the administrator: every course GS2 has (drafts and archived ones too), then OpenStreetMap by name. A mapped course GS2 has is one
      // result, its record. The name service is asked when the administrator searches, never while they type.
      if (path === "/api/admin/courses/find" && request.method === "GET") {
        const q = (url.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 80), at = validLatLng(url.searchParams.get("lat"), url.searchParams.get("lng")); if (q.length < 2) return Response.json({ ok: true, courses: [] });
        const low = (v: any) => String(v || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), toks = low(q).split(" ").filter(Boolean);
        const all: any[] = ((await (await catalog(env).fetch("https://do/adminlist")).json()) as any).courses || [], hit = (n: string, w: string) => { const t = low(`${n} ${w}`); return toks.every((x) => t.includes(x)); };
        const gs2 = all.filter((c) => hit(c.name, c.where)).slice(0, 40), byExt = new Map(all.filter((c) => c.ext?.osm).map((c) => [`osm_${c.ext.osm}`, c]));
        const jobs: any[] = await Promise.all(Object.keys(STATES).map(async (s) => (await catalog(env).fetch(`https://do/import-get?region=${s}`)).json().catch(() => null)));
        const map = new Map<string, any>(); for (const job of jobs) for (const r of Array.isArray(job?.rows) ? job.rows : []) if (r.name && hit(r.name, "")) map.set(r.id, { id: r.id, name: r.name, where: job.name, lat: r.lat, lng: r.lng, ...(r.st === "done" ? { holes: r.holes || 0, whole: !!r.whole, geo: r.geo || null } : {}) });
        let unavailable = false;
        if (url.searchParams.get("map") === "1") {
          const key = `https://cache/osmname/v1/${encodeURIComponent(q.toLowerCase())}`;
          const r = await cachedJson(key, 86400, async () => { const out = new Map<string, any>(); for (const words of osmQueries(q)) { const l = await osmNames(env, "search", { q: words, limit: "20" }); if (!l) return new Response(null, { status: 503 }); for (const p of l) { const h = osmHit(p); if (h && !out.has(h.id)) out.set(h.id, h); } if (out.size) break; } return Response.json({ courses: [...out.values()].slice(0, 12) }); }).catch(() => null);
          if (r?.ok) for (const h of ((await r.json()) as any).courses || []) { const was = map.get(h.id); map.set(h.id, { ...(was || {}), id: h.id, name: h.name, where: h.where || was?.where || "", lat: h.lat, lng: h.lng }); } else unavailable = true;
        }
        // A course with a prepared scorecard is found by the name on that scorecard too: many outlines on the map have no name, or an old one.
        if (url.searchParams.get("map") === "1") for (const c of await preparedCourses(env)) if (hit(c.name, c.town || "")) { const id = `osm_${c.id}`, was = map.get(id); map.set(id, { ...(was || {}), id, name: was?.name || c.name, where: was?.where || [c.town, c.state].filter(Boolean).join(", "), lat: was?.lat ?? c.lat, lng: was?.lng ?? c.lng }); }
        const near = (h: any) => all.find((c) => c.lat != null && low(c.name) === low(h.name) && hmHav([c.lat, c.lng], [h.lat, h.lng]) < 3000), osm: any[] = [], seen = new Set(gs2.map((c) => c.id));
        for (const h of map.values()) { const c = byExt.get(h.id) || near(h); if (c) { if (!seen.has(c.id)) { seen.add(c.id); gs2.push(c); } } else osm.push(h); }
        const rank = (n: string) => { const a = low(n), b = low(q); return a === b ? 0 : a.startsWith(b) ? 1 : 2; }, far = (c: any) => (at && c.lat != null ? hmHav([at.lat, at.lng], [c.lat, c.lng]) : 0), by = (a: any, b: any) => rank(a.name) - rank(b.name) || far(a) - far(b);
        return Response.json({ ok: true, courses: gs2.sort(by).slice(0, 40), osm: osm.sort(by).slice(0, 30), ...(unavailable ? { unavailable: true } : {}) });
      }
      // What the map has of one course that is not in GS2: every hole, some, or only its outline.
      if (path === "/api/admin/courses/osmlook" && request.method === "GET") {
        const id = url.searchParams.get("id") || ""; if (!OSM_ID.test(id)) return Response.json({ ok: false, error: "bad-id" }, { status: 400 });
        const l = await osmLook(env, id, NO_NAME).catch(() => null); if (!l) return Response.json({ ok: false, error: l === false ? "not-found" : "unavailable" }, { status: l === false ? 404 : 503 });
        return Response.json({ ok: true, id, holes: l.mapped, whole: l.card.ok, why: l.card.ok ? "" : osmWhy(l.card, l.tags) });
      }
      // A course is started: from the map (its place, and its card when the map holds the whole card and says so) or by hand. Always a draft.
      if (path === "/api/admin/courses/create" && request.method === "POST") {
        const b: any = await request.json().catch(() => ({})), osm = String(b.osm || ""), start = async (x: any) => { const r = await catalog(env).fetch("https://do/draftcourse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...x, by: adm.actor }) }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } }); };
        if (!osm) return start({ name: b.name, where: b.where, lat: b.lat, lng: b.lng });
        if (!OSM_ID.test(osm)) return Response.json({ ok: false, error: "bad-id" }, { status: 400 });
        const known: any = await (await catalog(env).fetch("https://do/extid", { method: "POST", body: JSON.stringify({ provider: "osm", id: osm.slice(4) }) })).json().catch(() => null); if (known?.id) return Response.json({ ok: true, id: known.id, existing: true });
        const l = await osmLook(env, osm, NO_NAME).catch(() => null); if (!l) return Response.json({ ok: false, error: l === false ? "not-found" : "unavailable" }, { status: l === false ? 404 : 503 });
        // no name on the map: the scorecard read for it says what it is called, or the administrator does
        const own = l.hit.name !== NO_NAME ? null : (await preparedCourses(env)).find((c) => `osm_${c.id}` === osm), name = l.hit.name !== NO_NAME ? l.hit.name : own?.name || String(b.name || "").trim(); // (without one only the record it already has is answered: `name-required` otherwise)
        return start({ name, where: l.hit.where || [own?.town, own?.state].filter(Boolean).join(", "), lat: l.hit.lat, lng: l.hit.lng, ext: { osm: osm.slice(4) }, holes: l.card.ok ? l.card.holes : [] });
      }
      if (path === "/api/admin/courses/publish" && request.method === "POST") { const b: any = await request.json().catch(() => ({})), r = await catalog(env).fetch("https://do/publishcourse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: b.id, by: adm.actor }) }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } }); }
      // Prepared, unpublished course data: read and added to behind this sign-in only (./preparedData.ts).
      if (path === "/api/admin/courses/prepared") {
        if (request.method === "POST") { const c = cleanBatch(await request.json().catch(() => null)); if (!c.ok) return Response.json(c, { status: 400 });
          const r = await catalog(env).fetch("https://do/prepared", { method: "POST", body: JSON.stringify({ state: c.state, rows: c.rows, by: adm.actor }) }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } }); }
        const u = new URL(request.url), st = u.searchParams.get("state") || "", kind = KINDS.find((k) => k === u.searchParams.get("kind")); if (request.method !== "GET" || !kind) return Response.json({ ok: false, error: "bad-kind" }, { status: 400 });
        const added = kind === "list" ? [] : ((await (await catalog(env).fetch(`https://do/prepared?kind=${kind}&state=${encodeURIComponent(st)}`)).json()) as any).rows;
        return Response.json({ ok: true, data: withAdded(kind, await shipped(kind, st), added) }, { headers: { "cache-control": "private, no-store" } });
      }
      if (path === "/api/admin/courses/package" && request.method === "POST") { const b: any = await request.json().catch(() => ({})), r = await catalog(env).fetch("https://do/coursepackage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: b.op, courses: b.courses, key: b.key, mark: b.mark, same: b.same, use: b.use === true, another: b.another, by: adm.actor }) }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } }); }
      if (path === "/api/admin/courses/carddraft" && request.method === "POST") { const b: any = await request.json().catch(() => ({})), r = await catalog(env).fetch("https://do/carddraft", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: b.id, op: b.op, card: b.card, baseVersion: b.baseVersion, by: adm.actor }) }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } }); }
      // "Auto-generate map": what OpenStreetMap has, laid into the draft that was sent. Only what is empty is filled; nothing is saved here (./mapFill.ts).
      if (path === "/api/admin/courses/mapfill" && request.method === "POST") {
        const b: any = await request.json().catch(() => ({})), rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(String(b.id || ""))}`)).json().catch(() => null);
        if (!rec?.found) return Response.json({ ok: false, error: "not-found" }, { status: 404 }); const at = validLatLng(rec.lat, rec.lng); if (!at) return Response.json({ ok: false, error: "no-location" }, { status: 400 });
        if (!Array.isArray(b.holes) || b.holes.length > 36) return Response.json({ ok: false, error: "bad-draft" }, { status: 400 });
        const raw = await osmRawFor(at.lat, at.lng); if (!raw.elements) return Response.json({ ok: false, error: raw.answered ? "no-geometry" : "provider-unavailable" }, { status: raw.answered ? 404 : 503 });
        const nines = b.layout ? String(b.layout).slice(2).split("+") : null, card = (rec.holes || []).filter((h: any) => !nines || nines.includes(String(h?.nine || "").toLowerCase().replace(/[^a-z0-9]/g, ""))), want: number[] = nines ? card.map((_: any, i: number) => i + 1) : [...new Set<number>(card.map((h: any) => Number(h.num)))], ext = /^[wr]\d+$/.test(String(rec.ext?.osm || "")) ? String(rec.ext.osm) : null;
        const one = (els: any[], byHand: boolean) => { if (byHand) return parseHoleMap({ elements: els }, at.lat, at.lng, 0, null); const p = ext && !nines ? parseHoleMap({ elements: els }, at.lat, at.lng, 0, null, null, { pickOsm: ext }) : null; return p?.available ? p : parseHoleMap({ elements: els }, at.lat, at.lng, want.length, rec.name); };
        const out = fillMap(raw.elements, { lat: at.lat, lng: at.lng, name: rec.name }, b.holes, { only: Number.isInteger(b.only) ? b.only : null, want: nines || !rec.holes?.length ? (nines ? want : []) : want, keep: b.keep && typeof b.keep === "object" ? b.keep : {} }, one);
        const ground = b.ground === true && out.error !== "partial" ? groundOf(raw.elements, at, ext) : null; // for the holes the map cannot number: the workspace places them by the scorecard (src/lib/courseSolver.ts)
        return Response.json({ ...out, ...(out.error === "partial" ? { error: "provider-unavailable" } : {}), ...(ground ? { ground } : {}) }, { status: out.ok ? 200 : out.error === "partial" ? 503 : 404 });
      }
      // Heights of points of one hole, from the USGS 3D Elevation Program (public domain), for an administrator to look at beside the distances. Nothing is stored and
      // nothing a golfer sees uses them (docs/review/p17/aerial_and_elevation.md).
      if (path === "/api/admin/courses/heights" && request.method === "POST") {
        const b: any = await request.json().catch(() => ({})), pts = (Array.isArray(b.pts) ? b.pts : []).slice(0, 40).map((p: any) => validLatLng(p?.[0], p?.[1])); if (pts.length < 2 || pts.some((p: any) => !p)) return Response.json({ ok: false, error: "bad-points" }, { status: 400 });
        const q = new URLSearchParams({ geometry: JSON.stringify({ points: pts.map((p: any) => [p.lng, p.lat]), spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryMultipoint", returnFirstValueOnly: "true", interpolation: "RSP_BilinearInterpolation", f: "json" });
        const r: any = await fetch("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": GS_UA }, body: q.toString(), signal: AbortSignal.timeout(15000) }).then((x) => x.json()).catch(() => null);
        if (!Array.isArray(r?.samples)) return Response.json({ ok: false, error: "provider-unavailable" }, { status: 503 }); const at = new Map<number, any>(r.samples.map((x: any) => [Number(x.locationId), x]));
        return Response.json({ ok: true, m: pts.map((_: any, i: number) => { const v = Number(at.get(i)?.value); return at.get(i) && String(at.get(i).value).trim() && Number.isFinite(v) ? Number(v.toFixed(2)) : null; }), cell: Math.max(...r.samples.map((x: any) => Number(x.resolution) || 0)) || null });
      }
      if (path === "/api/admin/courses/list" && request.method === "GET") return new Response(await (await catalog(env).fetch("https://do/adminlist")).text(), { headers: { "content-type": "application/json" } });
      if (path === "/api/admin/courses/activity" && request.method === "GET") { const id = url.searchParams.get("id"); return new Response(await (await catalog(env).fetch(`https://do/adminactivity${validCourseId(id) ? `?key=${encodeURIComponent("cid:" + id)}` : ""}`)).text(), { headers: { "content-type": "application/json" } }); }
      // P12 round 3 — resolve (or re-open) individual contradicted holes of a VERIFIED map: reason + evidence, bound to
      // the scorecard revision and geometry signature the administrator reviewed (from mapview), audited.
      // P12R3 — MAPPING CENTER: the server's own queue of course-data problems (./mapCenter.ts; stored in the catalog).
      if (path.startsWith("/api/admin/courses/mapcenter")) {
        const mc = async (body: any) => { const r = await catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } }); };
        if (path === "/api/admin/courses/mapcenter" && request.method === "GET") {
          ctx.waitUntil(mcRetry(env, ctx, 2).catch(() => [])); // bounded, backed-off re-asks of outages (never on a golfer's request)
          const r = await mc({ op: "list", status: url.searchParams.get("status") || "active", cid: url.searchParams.get("id") || "", limit: Number(url.searchParams.get("limit")) || 200 });
          const j: any = await r.json().catch(() => ({ ok: false }));
          // who a task can be assigned to: the signed-in administrator, and the administrators on record
          let admins: { actor: string; label: string }[] = [];
          try { const l: any = await adminAuthCall(env, { op: "list" }); admins = (Array.isArray(l?.admins) ? l.admins : []).filter((a: any) => a && a.active).map((a: any) => ({ actor: `acct:${a.account}`, label: String(a.label || "") })).slice(0, 50); } catch { admins = []; }
          // P12R3 (review) — who the administrators are is owner-only (as /api/admin/administrators is): a data-admin is
          // given only itself (it can take a task or hand it back); an owner sees everyone a task can be assigned to.
          if (adm.role !== "owner") admins = admins.filter((a) => a.actor === adm.actor);
          return Response.json({ ...j, me: adm.actor, admins }, { status: r.status, headers: { "cache-control": "no-store" } });
        }
        if (path === "/api/admin/courses/mapcenter/task" && request.method === "GET") return mc({ op: "get", id: Number(url.searchParams.get("id")) });
        if (path === "/api/admin/courses/mapcenter/task" && request.method === "POST") {
          const b = await request.json<any>().catch(() => ({}));
          if (b.action === "retry") { const out = await mcRetry(env, ctx, 1, Number(b.id), adm.actor); if (!out.length) return (out as any).cooldown ? Response.json({ ok: false, error: "retry-cooldown", message: "This course was asked for a moment ago. Wait a few seconds before asking again." }, { status: 429 }) : Response.json({ ok: false, error: "not-an-open-outage" }, { status: 409 }); const t: any = await (await mc({ op: "get", id: Number(b.id) })).json(); return Response.json({ ok: true, retried: out[0].result, task: t.task || null }); }
          // P12R3 (review) — with account administration on, a task is assigned to a REAL administrator: the caller, or
          // (owners only) an active administrator on record. A free-text identity is not stored as an assignee.
          if (b.action === "assign" && typeof b.assignee === "string" && b.assignee && b.assignee !== adm.actor && adminCfg(env).accounts) {
            let known = false;
            if (adm.role === "owner") { try { const l: any = await adminAuthCall(env, { op: "list" }); known = (Array.isArray(l?.admins) ? l.admins : []).some((a: any) => a && a.active && `acct:${a.account}` === b.assignee); } catch { known = false; } }
            if (!known) return Response.json({ ok: false, error: "unknown-assignee", message: "A task can only be assigned to an administrator on record." }, { status: 400 });
          }
          return mc({ op: "act", id: Number(b.id), action: b.action, assignee: typeof b.assignee === "string" ? b.assignee : "", reason: b.reason, by: adm.actor });
        }
        // P12F — read-only audit of every stored map and course record: one bounded page per call (the page's cursor comes back).
        if (path === "/api/admin/courses/mapcenter/audit" && request.method === "POST") { const b = await request.json<any>().catch(() => ({})); return mc({ op: "audit", cursor: typeof b.cursor === "string" ? b.cursor.slice(0, 200) : "", limit: Number(b.limit) || 0, dry: b.dry === true, by: adm.actor }); }
        // Check one course again from what the catalog holds (scorecard + saved maps). No provider request.
        if (path === "/api/admin/courses/mapcenter/recheck" && request.method === "POST") { const b = await request.json<any>().catch(() => ({})); if (!validCourseId(b.id)) return Response.json({ ok: false, error: "not-found" }, { status: 404 }); return mc({ op: "revalidate", cid: b.id }); }
        return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      }
      if (path === "/api/admin/courses/mapresolve" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        if (!validCourseId(b.id)) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
        const lay = b.layout == null || b.layout === "" ? null : validLayout(b.layout) ? String(b.layout) : undefined;
        if (lay === undefined) return Response.json({ ok: false, error: "bad-layout" }, { status: 400 });
        const r = await catalog(env).fetch("https://do/mapresolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coordkey: idMapKey({ cid: b.id, layout: lay }), holes: b.holes, reason: b.reason, evidence: b.evidence, cardRev: b.cardRev, geoSig: b.geoSig, revoke: !!b.revoke, by: adm.actor }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      if ((path === "/api/admin/courses/archive" || path === "/api/admin/courses/geoqa") && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const by = adm.actor; // audit identity comes from the authorization actually presented (account id, or a fingerprint of the key), never the body
        const r = await catalog(env).fetch(`https://do/${path.endsWith("archive") ? "archive" : "geoqa"}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...b, by }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      // P12R3 — which OpenStreetMap loop is which catalog nine. For 27 / 36-hole properties whose catalog nine names
      // differ from the loop names (or whose loops carry no name), an administrator assigns each nine (or, for a course
      // with no named nines on a ground that holds several loops, the whole course) to one loop. The loop is re-read
      // from OpenStreetMap here: only a loop that exists on this course's ground can be assigned. Audited in the catalog.
      if ((path === "/api/admin/courses/looplinks" && request.method === "GET") || (path === "/api/admin/courses/looplink" && request.method === "POST")) {
        const b: any = request.method === "POST" ? await request.json<any>().catch(() => ({})) : {};
        const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(String(request.method === "POST" ? b.id || "" : url.searchParams.get("id") || ""))}`)).json().catch(() => ({ found: false }));
        if (!rec || !rec.found || !validCourseId(rec.id)) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
        const nineNames: string[] = []; for (const h of rec.holes || []) { const raw = String(h?.nine ?? "").trim(); if (raw && !nineNames.includes(raw)) nineNames.push(raw); }
        const nk = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16);
        const nines = nineNames.length ? nineNames.map((n) => ({ nine: nk(n), label: n })) : [{ nine: "", label: "Whole course" }];
        const osmLoops = async (): Promise<{ loops: any[] | null; osmName: string | null; error?: string; status?: number }> => {
          if (rec.lat == null || rec.lng == null) return { loops: null, osmName: null, error: "no-location", status: 400 };
          const raw = await osmRawFor(Number(rec.lat), Number(rec.lng));
          if (!raw.elements) return { loops: null, osmName: null, error: raw.answered ? "no-geometry" : "provider-unavailable", status: raw.answered ? 404 : 503 };
          const built: any = parseHoleMap({ elements: raw.elements }, Number(rec.lat), Number(rec.lng), 0, rec.name, null);
          return { loops: built && built.available && Array.isArray(built.loops) ? built.loops : [], osmName: (built && built.osmName) || null };
        };
        if (request.method === "GET") {
          const lk: any = await (await catalog(env).fetch(`https://do/looplinks?id=${encodeURIComponent(rec.id)}`)).json().catch(() => ({ links: [] }));
          const o = await osmLoops();
          const live = (l: any) => { const g = (o.loops || []).find((x: any) => x.key === l.loop); return !o.loops ? null : !!g && (!l.start || !g.start || haversineMeters(Number(g.start[0]), Number(g.start[1]), Number(l.start[0]), Number(l.start[1])) <= 80); };
          return Response.json({ ok: true, course: { id: rec.id, name: rec.name }, nines, links: (lk.links || []).map((l: any) => ({ ...l, current: live(l) })), osmName: o.osmName, loops: o.loops, ...(o.error ? { osmError: o.error } : {}) });
        }
        const by = adm.actor, nine = nk(String(b.nine ?? ""));
        if (b.remove) { const r = await catalog(env).fetch("https://do/looplink", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: rec.id, nine, remove: true, reason: b.reason, by }) }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } }); }
        const o = await osmLoops();
        if (!o.loops) return Response.json({ ok: false, error: o.error }, { status: o.status || 503 });
        const g = o.loops.find((x: any) => x.key && x.key === String(b.loop || ""));
        if (!g || !Array.isArray(g.start)) return Response.json({ ok: false, error: "unknown-loop", loops: o.loops.map((x: any) => ({ key: x.key, label: x.label })), message: "That loop is not mapped on this course's ground in OpenStreetMap." }, { status: 400 });
        const r = await catalog(env).fetch("https://do/looplink", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: rec.id, nine, loop: g.key, label: g.label, start: g.start, reason: b.reason, by }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      // The OpenStreetMap courses drawn at this facility, each judged against the scorecard. Read-only: nothing is saved.
      if (path === "/api/admin/courses/osmcourses" && request.method === "GET") {
        const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(url.searchParams.get("id") || "")}`)).json().catch(() => ({ found: false }));
        if (!rec || !rec.found || !validCourseId(rec.id)) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
        if (rec.lat == null || rec.lng == null) return Response.json({ ok: false, error: "no-location" }, { status: 400 });
        const raw = await osmRawFor(Number(rec.lat), Number(rec.lng));
        if (!raw.elements) return Response.json({ ok: false, error: raw.answered ? "no-geometry" : "provider-unavailable" }, { status: raw.answered ? 404 : 503 });
        const oCard = !(rec.holes || []).some((h: any) => h && h.nine) ? cardFromRecord(rec.holes || [], rec.tees || null, { unit: declaredUnit(rec) }) : null;
        const listed: any = parseHoleMap({ elements: raw.elements }, Number(rec.lat), Number(rec.lng), 0, rec.name, oCard, { list: true });
        const out: any[] = [];
        for (const c0 of ((listed && listed.candidates) || []).slice(0, 8)) {
          const one = (c: any, group: string | null) => {
            const built: any = parseHoleMap({ elements: raw.elements }, Number(rec.lat), Number(rec.lng), 0, null, null, { pickOsm: c.osmId, ...(group ? { group } : {}) });
            const holes = built && built.available ? built.holes.filter((h: any) => Number.isFinite(h.ref)) : [];
            c.sig = osmSig(holes); c.ambiguous = (built && built.ambiguous) || null; // the preview is bound to exactly this geometry
            const rep = oCard && holes.length ? assocReport(holes, oCard) : null;
            out.push({ ...c, holes: holes.length, assoc: rep ? assocSummary(rep) : null, struct: built && built.available ? structSummary(structuralEvidence(built)) : null, outline: holes.map((h: any) => ({ ref: h.ref, par: h.par ?? null, line: h.line, greenC: h.greenC || null, tee: h.tee || null, yds: h.teeToGreenYds ?? null })) });
            return built;
          };
          const built = one(c0, null);
          // P12R3 — several loops on this ground (nines of a 27, two 18s in one boundary): each loop is offered on its
          // own, so an administrator can say which loop this course is.
          if (built && built.ambiguous && Array.isArray(built.loops) && built.loops.length > 1) for (const lp of built.loops.slice(0, 6)) if (lp.key) one({ ...c0, loop: lp.key, loopLabel: lp.label, name: `${c0.name || "Unnamed course"} — ${lp.label}` }, lp.key);
        }
        return Response.json({ ok: true, courses: out });
      }
      const wfOp = request.method === "POST" ? ({ "/api/admin/courses/mapdraft": "draft", "/api/admin/courses/mappreview": "preview", "/api/admin/courses/mappublish": "publish", "/api/admin/courses/maprestore": "restore" } as Record<string, string>)[path] || "" : path === "/api/admin/courses/maprevs" && request.method === "GET" ? "revs" : ""; // P12R3 workflow
      if (wfOp || (path === "/api/admin/courses/mapview" && request.method === "GET") || (path === "/api/admin/courses/mapedit" && request.method === "POST")) {
        const b: any = request.method === "POST" ? await request.json<any>().catch(() => ({})) : {};
        const id = String(request.method === "POST" ? b.id || "" : url.searchParams.get("id") || "");
        const rec: any = await (await catalog(env).fetch(`https://do/getraw?id=${encodeURIComponent(id)}`)).json().catch(() => ({ found: false }));
        if (!rec || !rec.found || !validCourseId(rec.id)) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
        const layouts = courseLayouts(rec.holes);
        const layoutIn = (request.method === "POST" ? b.layout : url.searchParams.get("layout")) || null;
        const lay = layouts.find((x) => x.layout === layoutIn); if (!lay) return Response.json({ ok: false, error: "bad-layout" }, { status: 400 });
        const course = { id: rec.id, name: rec.name, where: rec.where, lat: rec.lat ?? null, lng: rec.lng ?? null, holes: rec.holes || [], tees: rec.tees || null, defaultTee: rec.defaultTee || null, verified: !!rec.verified, version: rec.version || 1, unit: rec.unit || null, unitRecorded: !!rec.unitRecorded , coordSrc: rec.coordSrc || null };
        if (wfOp && (rec.lat == null || rec.lng == null)) return Response.json({ ok: false, error: "no-location" }, { status: 400 });
        if (rec.lat == null || rec.lng == null) return Response.json({ ok: true, course, layouts, layout: lay.layout, layoutLabel: lay.label, location: false, map: null });
        const ident: MapIdent = { cid: rec.id, layout: lay.layout };
        const mk = mapKeysFor(Number(rec.lat), Number(rec.lng), rec.name, (rec.holes || []).length, true, ident);
        let sm: any = await (await catalog(env).fetch(`https://do/getmap?${mk.q}`)).json().catch(() => null);
        // P12R3 (review 3) — NO map is stored for this course (the usual state of a course whose automatic build fails
        // its scorecard: such a build is served to golfers, with the failing holes held, and never banked). The
        // administrator is shown exactly that: the build golfers get now, from the same path a golfer's request takes
        // (the live-build cache first, so this is rarely a provider request), stamped the same way. Never the test course.
        // A build that would validate is shown the same way ("not saved"): it is banked by a golfer's request, not by a look.
        let live: any = null, liveState: "served" | "unreachable" | "none" | null = null, liveMap: any = null;
        if (request.method === "GET" && !(sm && sm.found)) {
          try {
            const lIdent = await mapIdentFor(env, Number(rec.lat), Number(rec.lng), rec.id, lay.layout, rec.name);
            if (lIdent && (lIdent as IdentAt).sandbox === false) {
              const nines = lay.layout ? String(lay.layout).slice(2).split("+") : null;
              const want = nines ? (rec.holes || []).filter((h: any) => nines.includes(String(h?.nine || "").toLowerCase().replace(/[^a-z0-9]/g, ""))).length : (rec.holes || []).length;
              // P13 — a build that is good enough for golfers is saved here too, by the same gate a golfer's request goes
              // through (/savemap). Before, an administrator who opened a perfectly good course was told it had no map.
              const L = await loadCourseMap({ ...mapDeps(env, ctx), metric: undefined }, { lat: Number(rec.lat), lng: Number(rec.lng), wantHoles: want, course: rec.name, ident: lIdent, layoutHint: lay.layout });
              if (L.banked || L.source === "saved") sm = await (await catalog(env).fetch(`https://do/getmap?${mk.q}`)).json().catch(() => sm); // it validated and is now the stored map
              if (!(sm && sm.found)) {
                liveMap = L.map;
                if (L.map && L.map.available && Array.isArray(L.map.holes) && L.map.holes.length) {
                  const m: any = JSON.parse(JSON.stringify(L.map)); normalizeHoleMap(m, L.prov);
                  stampAssoc(m, L.card, false, { authCard: !!L.card, integ: null, cardRev: L.cardRev, idKey: L.idKey, banked: false, asDrawn: true });
                  liveState = "served";
                  live = { holes: m.holes, osmName: m.osmName || null, hold: Array.isArray(m.holdHoles) ? m.holdHoles : [], guidance: m.guidance || null, geoState: m.geoState || null, ambiguous: !!m.ambiguous, source: L.source };
                } else liveState = L.map && L.map.reason === "provider-unavailable" ? "unreachable" : "none";
              }
            }
          } catch { live = null; liveState = null; liveMap = null; }
        }
        // P12 round 3 — an earlier (name- / coordinate-keyed) map is not this course's saved map until it is assigned.
        const saved = sm && sm.found && !sm.unadopted ? { key: sm.key, version: sm.version, verified: sm.verified, provenance: sm.provenance, confidence: sm.confidence, map: sm.map } : null;
        const earlier = sm && sm.found && sm.unadopted ? { key: sm.key, holes: Array.isArray(sm.map?.holes) ? sm.map.holes.length : 0, verified: !!sm.verified, status: sm.integrity?.status || null } : null;
        const integrity = saved && sm.integrity ? { ...sm.integrity, card: undefined } : null;
        // P12 §2/§3 — the scorecard the map is judged against (the whole course; composed nines are not validated yet)
        // and the full association report for the saved map.
        // P12R3 (review) — a selection of nines whose loops are assigned IS validated on the golfer path (the catalog
        // answers with the layout's composed card): the administrator's view and preview use that same card and state.
        const layCard: CardHole[] | null = sm && sm.cardState === "authoritative" && Array.isArray(sm.card) && sm.card.length >= 3 && (lay.layout || (rec.holes || []).some((h: any) => h && h.nine)) ? sm.card : null;
        const mCard = layCard || (!lay.layout && !(rec.holes || []).some((h: any) => h && h.nine) ? cardFromRecord(rec.holes || [], rec.tees || null, { unit: declaredUnit(rec) }) : null);
        const vIdKey: string | null = sm && typeof sm.idKey === "string" ? sm.idKey : null; // QA4: the catalog's identity key (identity evidence, see holeAssoc)
        const assoc = saved && mCard ? assocReport(saved.map?.holes || [], mCard, { identity: !saved.verified && identityFor(saved.map, vIdKey) }) : live && mCard ? assocReport(live.holes, mCard, { identity: identityFor(liveMap, vIdKey) }) : null;
        // `issues`: the one description of what is wrong with this course's map (src/lib/holeAssoc.ts mapIssues).
        const cState = layCard ? "authoritative" as const : lay.layout || (rec.holes || []).some((h: any) => h && h.nine) ? "layout" as const : !(rec.holes || []).length ? "absent" as const : rec.authoritative ? "authoritative" as const : "not-authoritative" as const;
        const issues = mapIssues({ map: saved ? saved.map : live ? { ...liveMap, available: true } : liveMap, card: cState === "layout" ? null : mCard, cardState: cState, cardRev: rec.cardRev || null, verified: !!saved?.verified, resolved: integrity?.resolved || [], stamp: integrity?.stamp, idKey: vIdKey, banked: !!saved || !live });
        // P12R3 — the mapping workflow. The draft is private to administrators and lives beside the published map.
        const dkey = saved ? saved.key : mk.key;
        const doPost = async (p: string, body: any) => { const r = await catalog(env).fetch(`https://do/${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json<any>().catch(() => ({ ok: false, error: "catalog-unavailable" })) }; };
        if (wfOp === "revs") { const rv = url.searchParams.get("rev"); return new Response(await (await catalog(env).fetch(`https://do/maprevs?key=${encodeURIComponent(dkey)}${rv ? `&rev=${encodeURIComponent(rv)}` : ""}`)).text(), { headers: { "content-type": "application/json" } }); }
        if (request.method === "GET") { const dr = await doPost("mapdraft", { coordkey: dkey, op: "get" }); return Response.json({ ok: true, course, layouts, layout: lay.layout, layoutLabel: lay.label, location: true, saved, earlier, card: mCard, assoc, key: mk.key, cardRev: rec.cardRev || null, integrity, issues, draft: dr.j && dr.j.ok ? dr.j.draft : null, cardAuthoritative: !!rec.authoritative, live, liveState }); }
        const by = adm.actor; // audit identity comes from the authorization actually presented (account id, or a fingerprint of the key), never the body
        if (wfOp === "draft") {
          const op = b.op === "discard" ? "discard" : b.op === "get" ? "get" : "save";
          const r = await doPost("mapdraft", { coordkey: dkey, op, holes: b.holes, ...(b.boundary !== undefined ? { boundary: b.boundary } : {}), baseVersion: b.baseVersion, noRef: b.noRef === true, by });
          return Response.json(r.j, { status: r.status });
        }
        if (wfOp === "preview") {
          // Exactly what a golfer's request would be answered with if the draft were published now: the same shared-map
          // stamp (./sharedMap stampAssoc: authoritative scorecard only, per-hole holds, verified-map conflicts and the
          // resolutions that still apply), guidance and coverage the golfer endpoint applies, on the draft's geometry.
          const r = await doPost("mapdraft", { coordkey: dkey, op: "build" });
          if (!r.j.ok) return Response.json(r.j, { status: r.status });
          const g: any = r.j.map ? JSON.parse(JSON.stringify(r.j.map)) : { available: false, holes: [] };
          if (r.j.draft && g.available) { g.tiedBy = "admin"; delete g.tiedCard; } // what publishing records
          const gCard = cState !== "layout" && mCard && mCard.length >= 3 ? mCard : null;
          // A resolution is bound to one scorecard revision AND one geometry: it carries over only if the draft leaves the geometry as published.
          const gInteg = integrity && integrity.geoSig === geoSigOf(g.holes) ? integrity : null;
          if (g.available) { stampAssoc(g, gCard, !!r.j.verified, { authCard: !!gCard, integ: gInteg, cardRev: rec.cardRev || null, banked: true }); g.cid = ident.cid; g.layout = ident.layout; normalizeHoleMap(g, "admin"); g.coverage = coverageReport(g); }
          const full = mCard && Array.isArray(g.holes) && g.holes.length ? assocReport(g.holes, mCard) : null;
          const gIssues = mapIssues({ map: g.available ? g : null, card: gCard, cardState: cState, cardRev: rec.cardRev || null, idKey: vIdKey, verified: !!r.j.verified, resolved: gInteg?.resolved || [], stamp: "current", banked: true });
          return Response.json({ ok: true, draft: !!r.j.draft, stale: !!r.j.stale, version: r.j.version, verified: !!r.j.verified, changes: r.j.changes || [], golfer: g, golferCard: !!gCard, assoc: full, issues: gIssues,
            measures: (Array.isArray(g.holes) ? g.holes : []).map((h: any) => measureHole(h)) });
        }
        if (wfOp === "publish" || wfOp === "restore") {
          const r = await doPost(wfOp === "publish" ? "mappublish" : "maprestore", { coordkey: dkey, baseVersion: b.baseVersion, reason: b.reason, evidence: b.evidence, override: b.override, confirm: b.confirm === true, geoOverride: b.geoOverride, refAck: b.refAck, verify: !!b.verify, rev: b.rev, preview: !!b.preview, by });
          return Response.json(r.j, { status: r.status });
        }
        // "Use this OpenStreetMap course": the Worker re-reads OSM and builds exactly the chosen course's holes.
        let replace: any = undefined;
        if (b.useOsm != null) {
          const raw = await osmRawFor(Number(rec.lat), Number(rec.lng));
          if (!raw.elements) return Response.json({ ok: false, error: raw.answered ? "no-geometry" : "provider-unavailable" }, { status: raw.answered ? 404 : 503 });
          // P12R §5 — chosen by its stable OpenStreetMap id and bound to the previewed geometry: if the provider's data
          // changed (or the course is gone) since the administrator looked at it, nothing is applied.
          const want = b.useOsm && typeof b.useOsm === "object" ? b.useOsm : null;
          if (!want || typeof want.osmId !== "string" || typeof want.sig !== "string") return Response.json({ ok: false, error: "osm-choice-required", message: "Choose the OpenStreetMap course again." }, { status: 400 });
          const built: any = parseHoleMap({ elements: raw.elements }, Number(rec.lat), Number(rec.lng), 0, null, null, { pickOsm: want.osmId, ...(typeof want.loop === "string" && want.loop ? { group: want.loop } : {}) });
          if (!built || !built.available) return Response.json({ ok: false, error: built?.reason === "osm-course-gone" ? "osm-changed" : "no-geometry", message: "OpenStreetMap no longer has that course as previewed. Reload the list." }, { status: built?.reason === "osm-course-gone" ? 409 : 404 });
          // P12R3 — a loop was chosen: exactly that loop must have been built. A loop key that is not on this ground is
          // refused (it used to fall through to whichever loop the parser shows by default).
          if (typeof want.loop === "string" && want.loop && !(Array.isArray(built.loop) && built.loop.length === 1 && built.loop[0] === want.loop)) return Response.json({ ok: false, error: "osm-changed", message: "OpenStreetMap no longer has that loop as previewed. Reload the list." }, { status: 409 });
          const bh = built.holes.filter((h: any) => Number.isFinite(h.ref));
          if (osmSig(bh) !== want.sig) return Response.json({ ok: false, error: "osm-changed", message: "OpenStreetMap's data for that course changed since the preview. Reload the list and check it again." }, { status: 409 });
          replace = { holes: bh, osmName: built.osmName || null, ...(built.partial ? { partial: true } : {}) };
        }
        if (!saved && !b.create && !replace) return Response.json({ ok: false, error: "no-map", message: "This course has no map yet." }, { status: 404 });
        const r = await catalog(env).fetch("https://do/mapedit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coordkey: saved ? saved.key : mk.key, baseVersion: b.baseVersion, edits: b.edits, renumber: b.renumber, replace, create: !saved, verify: !!b.verify, reason: b.reason, evidence: b.evidence, geoOverride: b.geoOverride, preview: !!b.preview, by }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      // PAR9 — whole-catalog scorecard audit (the admin review queue): every stored card through the trust validator.
      if (path === "/api/admin/courses/audit" && request.method === "GET") {
        const r = await catalog(env).fetch("https://do/auditall");
        return new Response(await r.text(), { headers: { "content-type": "application/json" } });
      }
      // PAR9 — admin card correction with reason + evidence (append-only log, version bump, provenance "admin").
      if (path === "/api/admin/courses/correct" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const r = await catalog(env).fetch("https://do/correctcard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...b, asStored: false, by: admBy("admin") }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      // P11-1 — reconciliation tool: duplicate candidates with evidence; preview / admin-approved merge; undo; history.
      if (path === "/api/admin/courses/duplicates" && request.method === "GET") return new Response(await (await catalog(env).fetch("https://do/dupes")).text(), { headers: { "content-type": "application/json" } });
      if (path === "/api/admin/courses/conflicts" && request.method === "GET") return new Response(await (await catalog(env).fetch("https://do/conflicts")).text(), { headers: { "content-type": "application/json" } });
      if (path === "/api/admin/courses/conflicts/resolve" && request.method === "POST") { const b = await request.json<any>().catch(() => ({})); return new Response(await (await catalog(env).fetch("https://do/conflictresolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...b, by: admBy("admin") }) })).text(), { headers: { "content-type": "application/json" } }); }
      if (path === "/api/admin/courses/merges" && request.method === "GET") return new Response(await (await catalog(env).fetch("https://do/merges")).text(), { headers: { "content-type": "application/json" } });
      if ((path === "/api/admin/courses/merge" || path === "/api/admin/courses/unmerge") && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const by = adm.actor; // audit identity comes from the authorization actually presented (account id, or a fingerprint of the key), never the body
        const r = await catalog(env).fetch(`https://do/${path.endsWith("unmerge") ? "unmerge" : "merge"}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...b, by }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      // P11-5 — audited admin location correction (see CourseCatalog /admincoords).
      if (path === "/api/admin/courses/location" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const r = await catalog(env).fetch("https://do/admincoords", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...b, by: admBy("admin") }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      if (path === "/api/admin/courses/verify" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const r = await catalog(env).fetch("https://do/setverified", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...b, by: admBy("admin") }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      if (path === "/api/admin/courses/delete" && request.method === "POST") {
        // P12R §8 — the legacy HARD delete is retired: it is irreversible, unaudited and has no screen. Archive (which is
        // recoverable, needs a reason and is audited) replaces it. It answers 410 unless the deployment explicitly
        // re-enables it (ADMIN_HARD_DELETE=1, not set anywhere), and even then it needs a reason and is audited.
        if ((env as any).ADMIN_HARD_DELETE !== "1") return Response.json({ ok: false, error: "retired", message: "Deleting a course is no longer available. Archive it instead: it is hidden from golfers and can be restored." }, { status: 410 });
        const body = await request.text();
        { let pb: any = {}; try { pb = JSON.parse(body); } catch { /* */ } const reason = String(pb?.reason || "").trim();
          if (reason.length < 3) return Response.json({ ok: false, error: "reason-required" }, { status: 400 });
          await catalog(env).fetch("https://do/archive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: pb.id, reason: `hard delete: ${reason}`, by: admBy("admin") }) }).catch(() => {}); }
        const r = await catalog(env).fetch("https://do/delete", { method: "POST", headers: { "content-type": "application/json" }, body });
        return new Response(await r.text(), { headers: { "content-type": "application/json" } });
      }

      if (path === "/api/admin/courses/rename" && request.method === "POST") {
        const body = await request.text();
        const r = await catalog(env).fetch("https://do/rename", { method: "POST", headers: { "content-type": "application/json" }, body });
        return new Response(await r.text(), { headers: { "content-type": "application/json" } });
      }

      // A state, course by course (worker/stateSurvey.ts): what OpenStreetMap has, and what GS2 has of it. One request per step, one server at a time. It
      // only reads; the one thing kept is the list itself. Writing courses is a stage of its own that the owner decides on, so it is refused here.
      if (path === "/api/admin/osm-import") {
        const getJob = async () => (await (await catalog(env).fetch(`https://do/import-get?region=${encodeURIComponent(url.searchParams.get("region") || "")}`)).json()) as any;
        const putJob = async (j: any) => { j.updatedAt = Date.now(); await catalog(env).fetch("https://do/import-put", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(j) }); };
        const show = (j: any, more: any = {}) => { if (!Array.isArray(j?.rows)) return Response.json({ status: "idle", build: BUILD }); const { rows, ...x } = j; return Response.json({ ...x, counts: surveyCounts(rows), ...more, build: BUILD }); }; // (a job of the earlier kind, by areas, is no list)
        const action = url.searchParams.get("action") || "status", post = request.method === "POST";
        const states = Object.entries(STATES).map(([id, s]) => ({ id, name: s.name }));
        // each course as GS2 has it now: a record made from this list, or by a golfer, since it was read
        const nowRows = async (all: any[]) => { const now: any[] = ((await (await catalog(env).fetch("https://do/adminlist")).json()) as any).courses || [], byId = new Map(now.map((c) => [c.id, c])), byExt = new Map(now.filter((c) => c.ext?.osm).map((c) => [`osm_${c.ext.osm}`, c]));
          return all.map((r: any) => { const c = byExt.get(r.id) || (r.cid ? byId.get(r.cid) : null); const { cid: _c, card: _k, conf: _f, map: _m, mapConf: _n, ...x } = r; if (!c) return x; const done = isPlayable(c); return { ...x, cid: c.id, ...(done ? { card: 1 } : {}), ...(c.card.verified ? { conf: 1 } : {}), ...(c.draft ? { draft: 1 } : c.archived ? { off: 1 } : {}), ...(isMapped(c) ? { map: 1 } : {}), ...(c.map.status === "verified" ? { mapConf: 1 } : {}), ...(c.plays ? { plays: c.plays } : {}) }; }); };
        // for Needs Review: the states that were read, and how many of their courses GS2 does not have yet
        if (action === "left") { const l: any[] = []; for (const s of states) { const j: any = await (await catalog(env).fetch(`https://do/import-get?region=${s.id}`)).json().catch(() => null); if (Array.isArray(j?.rows) && j.rows.length) l.push({ ...s, left: (await nowRows(j.rows)).filter((r: any) => toFinish(r) && !r.cid).length }); } return Response.json({ ok: true, states: l.filter((s) => s.left) }); }
        if (action === "status") { const j = await getJob(); if (!Array.isArray(j?.rows)) return Response.json({ status: "idle", states, build: BUILD });
          const rows = await nowRows(j.rows);
          return show({ ...j, rows }, { rows, states }); }
        if (action === "cancel") { const j = await getJob(); if (j && j.status === "running") { j.status = "stopped"; await putJob(j); } return show(j); }
        // the list the offline engine made (tools/courses): a whole state at once, without a request to a map server. It lists; it writes no course and no map
        if (action === "load" && post) {
          const b = await request.json<any>().catch(() => ({})), region = String(b.region || ""), st = Object.prototype.hasOwnProperty.call(STATES, region) ? STATES[region] : null, until = String(b.source?.dataUntil || ""); if (!st || b.area !== st.iso || !/^\d{4}-\d\d-\d\dT/.test(until)) return Response.json({ ok: false, error: "bad-list" }, { status: 400 });
          const was = await getJob(), before = Array.isArray(was?.rows) ? was : null; if (before?.status === "running" && Date.now() - before.updatedAt < 120000) return Response.json({ ok: false, error: "reading" }, { status: 409 }); if (before?.source && before.source.dataUntil > until) return Response.json({ ok: false, error: "older-list" }, { status: 409 });
          const rows = preparedRows(b.rows, before?.rows || []); if (!rows) return Response.json({ ok: false, error: "bad-list" }, { status: 400 });
          const same: any = await (await catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "surveyedall", rows: rows.map((r) => ({ ext: r.id.slice(4), name: r.name, lat: r.lat, lng: r.lng })) }) })).json(); rows.forEach((r, i) => { const k = same?.all?.[i]; if (k?.cid) { r.cid = k.cid; if (k.card) r.card = 1; if (k.confirmed) r.conf = 1; } });
          const j: SurveyJob = { status: "done", region, name: st.name, dryRun: true, rows, listed: true, asked: 0, startedAt: Date.now(), updatedAt: Date.now(), lastMessage: "", source: { file: String(b.source.file || "").slice(0, 80), dataUntil: until.slice(0, 20) } }; await putJob(j); return show(j);
        }
        if (action === "resume" && post) { const j = await getJob(); if (!Array.isArray(j?.rows)) return show(null); for (const r of j.rows) if (r.st === "failed" && r.half) r.tries = 0; j.status = "running"; await putJob(j); return show(j); }
        if (action === "start" && post) {
          const b = await request.json<any>().catch(() => ({})), region = String(b.region || "wi"), st = Object.prototype.hasOwnProperty.call(STATES, region) ? STATES[region] : null;
          if (!st) return Response.json({ ok: false, error: "unknown region" }, { status: 400 });
          if (b.dryRun === false) return Response.json({ ok: false, error: "reading-only", message: "This lists what is there. Nothing is imported from here." }, { status: 409 });
          const j: SurveyJob = { status: "running", region, name: st.name, dryRun: true, rows: [], listed: false, asked: 0, startedAt: Date.now(), updatedAt: Date.now(), lastMessage: "" }; await putJob(j); return show(j);
        }
        if (action === "step" && post) {
          const j = (await getJob()) as SurveyJob; if (!j || !Array.isArray(j.rows) || j.status !== "running") return show(j);
          if (!j.listed) {
            const data = await overpassJson(stateQuery(STATES[j.region].iso), 65000), rows = surveyRows(data?.elements); j.asked++;
            if (rows.length) { j.rows = rows; j.listed = true; j.lastMessage = `${rows.length} courses in ${j.name}`; } else { j.lastMessage = "No map server sent the list."; if (j.asked >= 5) j.status = "stopped"; }
            await putJob(j); return show(j);
          }
          const r = nextRow(j.rows); if (!r) { j.status = "done"; await putJob(j); return show(j); }
          const box = { lat: r.lat, lng: r.lng, half: r.half }, data = await overpassJson(groundQuery(box), 30000), els = data?.elements || (await osmMapElements(box.lat, box.lng, box.half).catch(() => null));
          const got = els && readCourse(r, els, (e, lat, lng, osmId) => parseHoleMap({ elements: e }, lat, lng, 0, osmId ? null : r.name || null, null, osmId ? { pickOsm: osmId } : undefined)); r.tries++;
          if (got) { delete r.why; Object.assign(r, got, { st: "done" }); const known: any = await (await catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "surveyed", ext: r.id.slice(4), name: r.name, lat: r.lat, lng: r.lng }) })).json().catch(() => null); if (known?.cid) { r.cid = known.cid; if (known.card) r.card = 1; if (known.confirmed) r.conf = 1; } }
          else { r.st = "failed"; r.why = els ? "The map servers sent it only in part." : "No map server answered."; }
          j.lastMessage = `${r.name || "Unnamed course"}: ${got ? `${r.holes} holes` : "not read"}`; if (!nextRow(j.rows)) j.status = "done"; await putJob(j); return show(j, { row: r });
        }
        return Response.json({ ok: false, error: "unknown action" });
      }

      // Walk the catalog: fill missing coords (geocode + persist), then probe OSM for hole coverage.
      // Paginate with ?offset & ?limit to be gentle on the public Overpass mirrors.
      if (path === "/api/admin/coverage" && request.method === "GET") {
        const offset = parseInt(url.searchParams.get("offset") || "0") || 0;
        const limit = Math.min(parseInt(url.searchParams.get("limit") || "30") || 30, 60);
        const idsParam = url.searchParams.get("ids");
        const ids = idsParam ? idsParam.split(",").map((s) => s.trim()).filter(Boolean) : null;
        const lr = await catalog(env).fetch("https://do/listfull");
        const all = (((await lr.json()) as any).courses || []) as any[];
        const slice = ids ? all.filter((c) => ids.includes(c.id)).slice(0, 12) : all.slice(offset, offset + limit);
        const out: any[] = [];
        for (const c of slice) {
          let lat = c.lat, lng = c.lng, source = "catalog";
          let geo: any = null;
          if (lat == null || lng == null) {
            const gr = await geocodeWithDebug(env, c.name, c.where || "", { fresh: true }); // the admin diagnostic always asks the providers
            if (gr.coords) {
              lat = gr.coords.lat; lng = gr.coords.lng; source = "geocoded";
              await catalog(env).fetch("https://do/setcoords", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: c.id, lat, lng, src: "geocode" }) });
            } else { source = "no-coords"; geo = gr.debug; }
          }
          let holesMapped = 0, mapErr: string | null = null, foundRaw: number | null = null, greens: number | null = null, tees: number | null = null;
          if (lat != null && lng != null) {
            try {
              const hm: any = await (await holeMapFor(lat, lng, c.holesN || 18)).json();
              foundRaw = hm.counts ? hm.counts.found : null;
              if (hm.counts) { greens = hm.counts.greens; tees = hm.counts.tees; }
              if (hm.available) holesMapped = (hm.holes || []).length; else mapErr = hm.error || "not-mapped";
            } catch { mapErr = "probe-failed"; }
          }
          out.push({ id: c.id, name: c.name, where: c.where, source, holesExpected: c.holesN, holesMapped, foundRaw, greens, tees, mapErr, geo });
        }
        return Response.json({ total: ids ? slice.length : all.length, offset, returned: slice.length, nextOffset: ids ? null : (offset + slice.length < all.length ? offset + slice.length : null), courses: out });
      }
      // [COMMISH] documented recovery: the site operator (ADMIN_KEY) names a new lead commissioner when the lead's account
      // is lost. Reason required; recorded in the event's permission audit. Works for Cups and leagues.
      if (path === "/api/admin/commish-recover" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const code = String(b.code || "").toUpperCase();
        if (!/^[A-Z0-9]{3,12}$/.test(code)) return Response.json({ ok: false, error: "bad-code" }, { status: 400 });
        const ns = b.kind === "league" ? env.LEAGUE : env.CUP_EVENT;
        const r = await ns.get(ns.idFromName(code)).fetch("https://do/commish-recover", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ acct: String(b.acct || ""), name: String(b.name || ""), reason: String(b.reason || "") }) });
        return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      }
      return new Response("Not found", { status: 404 });
    }

    // ---- Create a round (and save its course to the catalog) ----
    if (path === "/api/round" && request.method === "POST") {
      // GAP-4f — starting rounds: 120 an hour per signed-in account, or 240 an hour per address for a golfer without
      // an account. FAILS OPEN (a limiter outage never stops a round) and is far above any real use: a 36-group
      // outing starting from one clubhouse network inside an hour uses 36.
      const rAcct = request.headers.get("x-account-id") ? await accountAuth(env, request) : null;
      if (await softLimited(env, rAcct ? [{ key: "round-create:acct:" + rAcct.id, windowMs: 3600000, max: 120 }] : ipKnown(request) ? [{ key: "round-create:ip:" + clientIp(request), windowMs: 3600000, max: 240 }] : [])) return RL_TOO_MANY("rounds were started");
      const { lgStart: _lg, seatKeys: _sk, playId, ...cfg } = await request.json<any>(); // LGDASH9: league association + seat keys come only from /api/league/:code/start
      // Public/independent path: never org-owned and never test — those only come via org routes.
      cfg.env = "prod";
      const gate = await competitionCourseGate(env, cfg); // P11-4: an API-declared outing/league round is gated too
      if (gate) return Response.json({ ok: false, ...gate }, { status: gate.status || 422 });
      // P12 §4 — the ONE exception, decided by the server from the catalog (never from the client): an everyday
      // round on the synthetic test course is a SANDBOX round. Its scores, stats, history, handicap estimate, course
      // popularity and Live Course never mix with real golf (the existing env=test isolation does the rest).
      const sandboxRound = await sandboxCourseStrict(env, cfg);
      if (sandboxRound === null) return Response.json({ ok: false, error: "course-unavailable", message: "Course data is briefly unavailable. Try again in a moment.", retryable: true }, { status: 503 });
      // P12R §3 — and only an account the server has just confirmed (platform owner / test-club staff) may start one.
      // Anyone else is refused: knowing the course id is not access.
      const sbxBy = sandboxRound ? await sandboxEligible(env, request) : null;
      if (sandboxRound && (cfg.outing || cfg.league || cfg.tournament || cfg.roundType === "league" || cfg.roundType === "tournament" || !sbxBy)) return Response.json({ ok: false, error: "sandbox-auth", message: `${SANDBOX_NAME} is only available to its testers.` }, { status: 403 });
      delete cfg.sbxRound;
      // P12E — the VERIFIED account that started an everyday round is remembered privately by the round (never in its
      // public state), so the same golfer can correct the round's course / tee from any of their devices.
      const creator = rAcct;
      // P13-K — a planned round has ONE round: its code is reserved in the plan before anything is created.
      let play = playId ? await reserveStart(env, playId, creator?.id || null) : null;
      if (playId && !play) return Response.json({ ok: false, error: "plan", message: "This planned round can only be started by its organizer." }, { status: 403 });
      if (play?.done) return Response.json({ code: play.code, adminToken: play.adminToken, existed: true }, { headers: { "cache-control": "no-store" } });
      const make = (fixed?: { code: string; adminToken: string; tag: string }) => createRound(env, ctx, { ...cfg, orgId: null, env: sandboxRound ? "test" : "prod", owner: null, ...(sandboxRound ? { sbxRound: true } : {}) }, fixed, creator ? creator.id : null); // COURSE-COMP: never a client-declared owner
      let made; try { made = await make(play || undefined); }
      catch (e) { if (!play || !(play = await reserveStart(env, playId, creator!.id, true))) throw e; made = await make(play); } // the reserved code was already another round's
      const { code, adminToken } = made; if (play) await commitStart(env, playId, creator!.id, code);
      let sbx: string | undefined;
      if (sandboxRound) ctx.waitUntil(catalog(env).fetch("https://do/sandboxcourse", { method: "POST", body: JSON.stringify({ note: { code, by: sbxBy!.id } }) }).catch(() => {}));
      let sbt: string | undefined, sbxExp: number | undefined;
      if (sandboxRound) { try { const mt: any = await (await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)).fetch("https://do/sbx-mint", { method: "POST", body: JSON.stringify({ accountId: sbxBy!.id }) })).json(); if (mt && mt.ok) { sbx = mt.pass; sbt = mt.ticket; sbxExp = mt.exp; } } catch { /* the client asks again */ } }
      return Response.json({ code, adminToken, ...(sandboxRound ? { env: "test", sbx, sbt, sbxExp } : {}) }, sandboxRound ? { headers: { "cache-control": "no-store" } } : undefined);
    }

    // ---- Clubhouse live field: every active round at a course (admin only) ----
    if (path === "/api/clubhouse" && request.method === "GET") {
      { const adm = await adminPrincipal(env, request); if ("deny" in adm) return new Response("Unauthorized", { status: adm.deny }); // P12R3: same gate as /api/admin/*
        if (adminRouteRole(path, request.method) === "owner" && adm.role !== "owner") return new Response("Forbidden", { status: 403 }); } // P12R3 (review): the live board is owner-only
      const lat = parseFloat(url.searchParams.get("lat") || "");
      const lng = parseFloat(url.searchParams.get("lng") || "");
      if (!isFinite(lat) || !isFinite(lng)) return Response.json({ rounds: [] });
      const ck = `${lat.toFixed(4)},${lng.toFixed(4)}`;
      let list: any[] = [];
      try { list = ((await (await catalog(env).fetch(`https://do/field/list?key=${encodeURIComponent(ck)}`)).json()) as any).rounds || []; } catch { /* */ }
      // Fan out to each round's live state; drop any that no longer exist.
      const rounds = await Promise.all(list.map(async (r: any) => {
        try {
          const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(r.code)));
          const rr = await stub.fetch("https://do/");
          if (!rr.ok) return null;
          const st: any = await rr.json();
          if (st && st.env === "test") return null; // defense-in-depth: sandbox rounds never surface here
          let positions: Record<string, any> = {};
          try { positions = ((await (await stub.fetch("https://do/positions")).json()) as any).positions || {}; } catch { /* */ }
          return { code: r.code, name: r.name, outing: !!r.outing, state: st, positions };
        } catch { return null; }
      }));
      return Response.json({ rounds: rounds.filter(Boolean) }, { headers: { "cache-control": "no-store" } });
    }

    // ---- Accounts: optional cross-device profile (passwordless id + secret) ----
    { const r = await handleGap4(path, request, g4); if (r) return r; } // GAP-4b/g/i
    { const r = await handleIssues(path, request, { catalog: g4.catalog, account: (rq) => accountAuth(env0, rq), limited: g4.limited, ip: g4.ip, salt: String(env.ADMIN_KEY || "gs2") }); if (r) return r; } // P16: Report an issue
    if (path === "/api/account/create" && request.method === "POST") {
      // GAP-4f — 120 new device accounts an hour per address (an outing's worth of new phones on one network), fail open.
      // Everyday golf needs no account, so a refusal here never stops a round.
      if (ipKnown(request) && (await softLimited(env, [{ key: "acctcreate:ip:" + clientIp(request), windowMs: 3600000, max: 120 }]))) return RL_TOO_MANY("new accounts were made");
      const b = await request.json<any>().catch(() => ({}));
      const id = "a_" + genCode(14), secret = genCode(24);
      await env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id)).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret, name: String(b.name || "").slice(0, 40) }) });
      acctLog(g4, id, "created", { how: "device" });
      return Response.json({ ok: true, accountId: id, secret, name: String(b.name || "").slice(0, 40) });
    }

    // Is a username free and well-formed? (live check as the user types)
    if (path === "/api/account/username-available" && request.method === "GET") {
      const uname = normUser(url.searchParams.get("u"));
      if (!USERNAME_RE.test(uname)) return Response.json({ valid: false, available: false });
      // Privacy closure — this check needs no sign-in (it runs while a new golfer types), so it is the one place a
      // username's existence can be asked anonymously. 300 checks in ten minutes per address covers a whole outing
      // signing up on one network; a sweep of the username space is cut off. Fails open, and a limited reply never
      // blocks a sign-up: it carries `limited` (the current app then shows no verdict) and reads as "available" to an
      // older cached app, whose Create button would otherwise lock. Sign-up itself re-checks the name and is limited
      // separately, and the limited reply is the same for a taken and a free name, so it tells a sweep nothing.
      if (ipKnown(request) && (await softLimited(env, [{ key: "uavail:ip:" + clientIp(request), windowMs: 600000, max: 300 }]))) return Response.json({ valid: true, available: true, limited: true }, { status: 429, headers: { "cache-control": "no-store" } });
      const r = await credStub(env, uname).fetch("https://do/record");
      const d: any = await r.json();
      return Response.json({ valid: true, available: !d.exists });
    }

    // Sign up: pick a unique username + password, which creates a fresh account and links the two.
    if (path === "/api/account/signup" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const uname = normUser(b.username);
      const password = String(b.password || "");
      // Throttle account creation per IP (no trusted identity yet) before any expensive work.
      const rl = await rateLimited(env, [{ key: "signup:ip:" + clientIp(request), windowMs: 3600000, max: 20 }], { required: true });
      if (rl.limited) return rlReject(rl);
      if (!USERNAME_RE.test(uname)) return Response.json({ ok: false, error: "Usernames are 3–20 characters: letters, numbers, or underscores." });
      if (password.length < 6) return Response.json({ ok: false, error: "Password must be at least 6 characters." });
      const existing: any = await (await credStub(env, uname).fetch("https://do/record")).json();
      if (existing.exists) return Response.json({ ok: false, error: "That username is taken." });
      const id = "a_" + genCode(14), secret = genCode(24);
      const name = String(b.name || b.username || "").slice(0, 40);
      await env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id)).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secret, name, username: uname }) });
      const { hash, salt, pwVer } = await hashPassword(password);
      const cr: any = await (await credStub(env, uname).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: String(b.username).slice(0, 20), accountId: id, secret, pwHash: hash, pwSalt: salt, pwVer }) })).json();
      if (!cr.ok) return Response.json({ ok: false, error: "That username was just taken — try another." });
      acctLog(g4, id, "created", { how: "signup" });
      return Response.json({ ok: true, accountId: id, secret, name, username: uname });
    }

    // Log in from any device: username + password -> the account's id + secret.
    if (path === "/api/account/login" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const uname = normUser(b.username);
      const password = String(b.password || "");
      if (!uname || !password) return Response.json({ ok: false });
      // Rate-limit BEFORE the expensive PBKDF2. Check both username and IP buckets so neither rotating
      // the username nor distributing across IPs bypasses the limit. Rolling window ⇒ no permanent lockout.
      const rl = await rateLimited(env, [
        { key: "login:user:" + uname, windowMs: 900000, max: 20 },
        { key: "login:ip:" + clientIp(request), windowMs: 900000, max: 50 },
      ], { required: true });
      if (rl.limited) return rlReject(rl);
      const rec: any = await (await credStub(env, uname).fetch("https://do/record")).json();
      if (!rec.exists || !(await verifyPassword(password, rec.pwHash, rec.pwSalt, rec.pwVer))) return Response.json({ ok: false, error: "Wrong username or password." });
      // Migrate-on-login: if the stored hash predates the current version, transparently re-hash at the
      // new params. One atomic write in the AccountCred DO (serialized ⇒ concurrent-login safe).
      if (needsRehash(rec.pwVer)) {
        const up = await hashPassword(password);
        await credStub(env, uname).fetch("https://do/setpw", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ admin: true, pwHash: up.hash, pwSalt: up.salt, pwVer: up.pwVer }) });
      }
      // Verify the cached secret is still AUTHORITATIVE before returning it — never hand out a stale
      // secret left by a half-finished rotation. If it no longer authorizes, reconcile from the
      // authoritative store (UserProfile) and refresh the cache. This makes login self-healing.
      let secret = String(rec.secret || "");
      const prof = env.USER_PROFILE.get(env.USER_PROFILE.idFromName(rec.accountId));
      const authed = await prof.fetch("https://do/auth", { headers: { "x-secret": secret } });
      if (!authed.ok) {
        const cur: any = await (await prof.fetch("https://do/currentsecret")).json().catch(() => ({}));
        secret = String(cur.secret || "");
        if (secret) await credStub(env, uname).fetch("https://do/setsecret", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ admin: true, secret }) });
      }
      acctLog(g4, String(rec.accountId), "signed-in", {});
      return Response.json({ ok: true, accountId: rec.accountId, secret, username: rec.username });
    }

    // Attach a username + password to an existing (passwordless) account, so it can sign in elsewhere.
    if (path === "/api/account/set-credentials" && request.method === "POST") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const b = await request.json<any>().catch(() => ({}));
      const uname = normUser(b.username);
      const password = String(b.password || "");
      if (!USERNAME_RE.test(uname)) return Response.json({ ok: false, error: "Usernames are 3–20 characters: letters, numbers, or underscores." });
      if (password.length < 6) return Response.json({ ok: false, error: "Password must be at least 6 characters." });
      const existing: any = await (await credStub(env, uname).fetch("https://do/record")).json();
      if (existing.exists) return Response.json({ ok: false, error: "That username is taken." });
      const { hash, salt, pwVer } = await hashPassword(password);
      const cr: any = await (await credStub(env, uname).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: String(b.username).slice(0, 20), accountId: a.id, secret: a.secret, pwHash: hash, pwSalt: salt, pwVer }) })).json();
      if (!cr.ok) return Response.json({ ok: false, error: "That username was just taken — try another." });
      // Record the username on the profile so credential rotation can refresh this credential copy.
      await a.stub.fetch("https://do/setusername", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ username: uname }) });
      await dirSync(env, a); // P14-A
      acctLog(g4, a.id, "credentials-set", {});
      return Response.json({ ok: true, username: uname });
    }
    if (path === "/api/account/me" && request.method === "GET") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const r = await a.stub.fetch("https://do/me", { headers: { "x-secret": a.secret } });
      // A platform owner is told so about their OWN account (display only: the test-club route re-checks the
      // allowlist), so Course Management can offer the test club to an owner who already belongs to a real club.
      if (r.ok && String(env.PLATFORM_OWNERS || "").split(",").map((x) => x.trim()).filter(Boolean).includes(a.id)) {
        const me: any = await r.json().catch(() => null);
        if (me && typeof me === "object") return Response.json({ ...me, platformOwner: true });
        return Response.json({ ok: false }, { status: 502 });
      }
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
    }
    // P12 final (H) — the account's own data as one downloadable document (everything the profile object holds for
    // this account: name, username, rounds, test rounds, friends, handicap seed, preferences, club memberships,
    // recently deleted rounds). Signed-in account only; the account secret is never part of it.
    if (path === "/api/account/export" && request.method === "GET") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      if ((await rateLimited(env, [{ key: "acctexport:acct:" + a.id, windowMs: 3600000, max: 20 }], { required: false })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: { "cache-control": "no-store" } });
      const me: any = await (await a.stub.fetch("https://do/me", { headers: { "x-secret": a.secret } })).json().catch(() => null);
      if (!me || !me.ok) return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
      const sh: any = await (await a.stub.fetch("https://do/shots?all=1", { headers: { "x-secret": a.secret } })).json().catch(() => null); if (!sh?.ok) return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } }); // P16-B1: never an export that silently leaves the shots out
      const { ok: _ok, ...data } = me; if (Object.keys(sh.rounds || {}).length) data.shots = sh.rounds;
      acctLog(g4, a.id, "exported", {});
      return new Response(JSON.stringify({ format: "gs2-account-export-1", exportedAt: new Date().toISOString(), accountId: a.id, data }, null, 1), { headers: { "content-type": "application/json", "cache-control": "no-store", "content-disposition": `attachment; filename="gs2-account-export.json"` } });
    }
    if (path === "/api/account/prefs" && request.method === "PUT") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const body = await request.text();
      const r = await a.stub.fetch("https://do/prefs", { method: "PUT", headers: { "x-secret": a.secret, "content-type": "application/json" }, body });
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
    }
    // P16-B1 — the golfer's own tracked shots (worker/shots.ts): read, saved and deleted by their signed-in account only.
    if (path === "/api/account/shots" && ["GET", "PUT", "DELETE"].includes(request.method)) {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 }); const body = request.method === "GET" ? undefined : await request.text();
      if (body && body.length > SHOT_LIMIT.body) return Response.json({ ok: false, error: "too-large" }, { status: 413, headers: { "cache-control": "no-store" } });
      const ask = (h: Record<string, string> = {}) => a.stub.fetch("https://do/shots" + url.search, { method: request.method, headers: { "x-secret": a.secret, "content-type": "application/json", ...h }, body }); let r = await ask();
      if (r.status === 409 && request.method === "PUT") { // a round this account's own records say nothing about: ask the round itself, once
        const need: any = await r.json().catch(() => null), b: any = JSON.parse(body || "{}"), e = need?.error === "need-env" ? await shotEnv(env, a.id, String(b.round), b.cup, need.cups || []) : null;
        if (!e) return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } }); if (e === "unknown") return Response.json({ ok: true, unknown: true }, { headers: { "cache-control": "no-store" } });
        r = await ask({ "x-shot-env": e });
      }
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    if (path === "/api/account/round" && request.method === "PUT") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const snap = await request.json<any>().catch(() => null);
      if (!snap || !snap.code) return Response.json({ ok: false });
      // A-03 / B-02 / B-03 — the CLIENT write path; NEVER the authoritative managed-result writer. Resolve
      // the round's truth server-side and never trust the client's env/source/lifecycle/revision/participant.
      //  (1) env: sandbox goes to a namespace stats/handicaps never read.
      //  (2) managed vs casual: a managed round is stored as a NON-authoritative participation snapshot
      //      (no server rev, provisional) AND only when THIS account is a verified Phase A participant
      //      (holds a claimed slot). An unverified managed association is REFUSED — the golfer keeps their
      //      local record and can retry once their claim is established.
      //  (3) a retired round is NOT resurrected.
      //  (4) a TRANSIENT lookup failure (DO unreachable) must NOT reclassify a managed/sandbox round as
      //      prod casual — it is deferred (503) so the client retries; only a SUCCESSFUL "no managed state"
      //      resolution is treated as a legitimate offline/manual casual round.
      let roundEnv = "prod", managed = false, owns = false, serverEventId: any = undefined, owner: any = null; let tourn = false;
      let resolved = false, retired = false; let clientAuthored = false; let sbxRoundRec = false;   // WS-SV — historical/imported (no live round)
      try {
        const rr = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(snap.code).toUpperCase())).fetch("https://do/acct-resolve", { headers: { "x-account": a.id } });
        if (rr.status === 410) { retired = true; resolved = true; }
        else if (rr.ok) { const rs: any = await rr.json().catch(() => null); if (rs && rs.ok) { resolved = true; roundEnv = rs.env === "test" ? "test" : "prod"; managed = !!rs.managed; owns = !!rs.owns; owner = rs.owner ?? null; if (rs.eventId != null) serverEventId = rs.eventId; tourn = !!rs.tournament; clientAuthored = rs.exists === false; sbxRoundRec = rs.sbx === true; } }
      } catch { /* transient — leave resolved=false */ }
      // P12R3 — a test-course round's record is accepted only from an account that may play there now.
      if (resolved && sbxRoundRec && !(await sandboxEligibleId(env as any, a.id))) return Response.json({ ok: false, error: "sandbox-auth" }, { status: 403 });
      if (retired) return Response.json({ ok: false, error: "retired" });
      // C-1 — FAIL CLOSED. The round's classification (sandbox vs prod, managed vs casual) is established ONLY
      // by the authoritative resolver, never by client markers (a sandbox/managed record can omit them). A
      // round we could not positively resolve is NEVER downgraded to a production casual record; it is
      // DEFERRED (the client keeps it locally and retries), so an unresolved sandbox/managed round can't leak
      // into real history and personal data is preserved pending a successful resolution.
      if (!resolved) return Response.json({ ok: false, error: "defer", retryable: true }, { status: 503 });
      // P12R3 (review) — a record with NO live round is classified by its course exactly as /api/round classifies a new
      // round: the test course (catalog flag, its name, or its ground) is sandbox. A non-tester's record is refused, a
      // tester's is stored in the test namespace, and a catalog that cannot say defers (never guessed "real").
      if (clientAuthored) {
        const sb = await sandboxCourseStrict(env, { courseId: typeof snap.courseId === "string" ? snap.courseId : (typeof snap.catalogCourseId === "string" ? snap.catalogCourseId : null), courseName: snap.courseName ?? snap.course?.name, lat: snap.lat, lng: snap.lng });
        if (sb === null) return Response.json({ ok: false, error: "defer", retryable: true }, { status: 503 });
        if (sb) { if (!(await sandboxEligibleId(env as any, a.id))) return Response.json({ ok: false, error: "sandbox-auth" }, { status: 403 }); roundEnv = "test"; }
      }
      // B-03 — refuse to attach an unverified managed participation to a personal account.
      if (managed && !owns) return Response.json({ ok: false, error: "unverified-managed", retryable: true }, { status: 409 });
      // Strip ALL client-supplied authoritative fields — a client can never mint a server revision/lifecycle.
      delete snap.rev; delete snap.lifecycle; delete snap.authoritative;
      snap.env = roundEnv;
      if (managed) {
        snap.source = tourn ? "tournament" : "outing"; snap.provisional = true; if (serverEventId !== undefined) snap.eventId = serverEventId;
        // C-2 — bind the stored snapshot to the VERIFIED participant slot this account owns. The client cannot
        // attach another golfer's scorecard: the participant is set server-side, overriding any client claim.
        if (owner != null) snap.participant = String(owner);
      } else {
        snap.source = "casual"; delete snap.provisional; delete snap.participant;
      }
      // WS-SV — a client-authored record (historical entry / scorecard import) has no live round that validated its
      // edits, so the account store validates it: putts above strokes are refused with the holes to fix (cells that
      // are identical in the already-stored copy are grandfathered and stay flagged, never rewritten).
      const sm = intakeSim(snap, clientAuthored); if (sm && "res" in sm) return sm.res; // simulator round: checked and stored sealed (worker/simIntake.ts)
      const r = await a.stub.fetch("https://do/round", { method: "PUT", headers: { "x-secret": a.secret, "content-type": "application/json", ...(clientAuthored ? { "x-sv-validate": "1" } : {}) }, body: JSON.stringify(sm ? sm.snap : snap) });
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
    }
    if (path === "/api/account/round" && request.method === "DELETE") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const r = await a.stub.fetch("https://do/round", { method: "DELETE", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: await request.text() });
      return new Response(r.body, { status: r.status });
    }
    // Package A — set the entered handicap seed (follows the account across devices).
    if (path === "/api/account/hcp" && (request.method === "PUT" || request.method === "DELETE")) {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      // Forward the query string (e.g. ?rev=<n> on DELETE) so the DO can do a compare-and-delete.
      const r = await a.stub.fetch("https://do/hcp" + (new URL(request.url).search || ""), { method: request.method, headers: { "x-secret": a.secret, "content-type": "application/json" }, body: request.method === "DELETE" ? undefined : await request.text() });
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
    }
    if (path === "/api/account/cup" && (request.method === "PUT" || request.method === "DELETE")) {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const body = await request.text();
      if (request.method === "PUT") { let c: unknown = ""; try { c = JSON.parse(body)?.code; } catch { /* the list itself answers */ } const no = await listRefusal(env, "cup", c, a.id); if (no) return no; } // P15-E
      const r = await a.stub.fetch("https://do/cup", { method: request.method, headers: { "x-secret": a.secret, "content-type": "application/json" }, body });
      return new Response(r.body, { status: r.status });
    }
    if (path === "/api/account/name" && request.method === "POST") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const r = await a.stub.fetch("https://do/name", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: await request.text() });
      if (r.ok) await dirSync(env, a); // P14-A
      return new Response(r.body, { status: r.status });
    }
    if (path === "/api/account/friends" && request.method === "POST") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const fbody = await request.text();
      // Removing someone from the partner list also ends any friendship with them, on both accounts, at once.
      try { const fb = JSON.parse(fbody); if (fb && fb.removeId && friendIdOk(fb.removeId)) await endFriendship(env, a, String(fb.removeId)); } catch { /* not JSON: the account object answers */ }
      const r = await a.stub.fetch("https://do/friends", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: fbody });
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
    }
    if (path === "/api/account/link" && request.method === "POST") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      // Throttle device-link minting per account + IP.
      const rl = await rateLimited(env, [
        { key: "link:acct:" + a.id, windowMs: 3600000, max: 30 },
        { key: "link:ip:" + clientIp(request), windowMs: 3600000, max: 60 },
      ], { required: true });
      if (rl.limited) return rlReject(rl);
      // A code is handed out only once it is on file: one that was not stored would be refused on the other device.
      const code = genCode(6); let kept = false;
      try { const m = await catalog(env).fetch("https://do/linkmint", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, account: a.id, secret: a.secret }) }); kept = m.ok && ((await m.json()) as any)?.ok === true; } catch { /* not kept */ }
      return kept ? Response.json({ ok: true, code }) : Response.json({ ok: false, error: "link-unavailable" }, { status: 503 });
    }
    if (path === "/api/account/claim" && request.method === "POST") {
      // Throttle device-link CLAIM hard, per IP — the short code is the only secret, so this is the
      // brute-force surface. Fail closed when the limiter is unavailable.
      const rlc = await rateLimited(env, [{ key: "claim:ip:" + clientIp(request), windowMs: 900000, max: 30 }], { required: true });
      if (rlc.limited) return rlReject(rlc);
      const b = await request.json<any>().catch(() => ({}));
      const code = String(b.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const r = await catalog(env).fetch(`https://do/linkclaim?code=${encodeURIComponent(code)}`);
      const d: any = await r.json();
      if (!d || !d.account) return Response.json({ ok: false });
      return Response.json({ ok: true, accountId: d.account, secret: d.secret });
    }
    // Workstream G — friends (requests, acceptance, privacy, block) and the permission-checked friend view.
    if (path.startsWith("/api/friends") || path.startsWith("/api/account/card/")) {
      const fr = await handleFriends(env, request, path, { accountAuth, rateLimited, rlReject, clientIp, credStub, normUser, USERNAME_RE });
      if (fr) return fr;
    }

    // P13-H / P13-K — invitations and planned rounds. `ask` is this app's own public API as a signed-out visitor sees it.
    if (path === "/api/invite" || path.startsWith("/api/invite/") || path === "/api/play" || path.startsWith("/api/play/") || path === "/api/golf" || path.startsWith("/api/golf/")) {
      const ask = (p: string, body?: any) => app.fetch(new Request(url.origin + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": request.headers.get("cf-connecting-ip") || "" }, body: body ? JSON.stringify(body) : undefined }), env, ctx);
      const deps = { accountAuth, rateLimited, rlReject, clientIp, ask };
      const outlook = async (lat: number, lng: number, date: string, time: string | null) => {
        const wd = wxDeps(env, ctx, request), key = `https://cache/outlook3/${wd.model ? "m" : "n"}/${lat.toFixed(2)},${lng.toFixed(2)}/${date}/${time ? time.slice(0, 2) : "day"}`;
        if (!outlookRange(date, Date.now(), wd.model)) return Response.json({ ok: false });
        if (await provOver(env, request)) return (await cachedOnly(key)) || Response.json({ ok: false }, { headers: { "cache-control": "no-store" } });
        return cachedJson(key, 10800, async () => { try { const o = await readOutlook(wd, lat, lng, date, time); return Response.json(o, o.ok ? undefined : { status: 502 }); } catch { return Response.json({ ok: false }, { status: 502 }); } });
      };
      const pr = (await handleInvites(env, request, path, deps)) || (await handlePlays(env, request, path, url, { ...deps, outlook }))
        || (await handleGolfFeed(env, request, path, url, { ...deps, envOk: (e) => e === "test" || env.COURSE_MGMT === "ga", plays: (r) => handlePlays(env, r, "/api/play", url, { ...deps, outlook }) }));
      if (pr) return pr;
    }

    // Add a registered golfer by EXACT username (the player picker). Deliberately not a fuzzy directory
    // search — that would expose accounts. Signed-in only, rate-limited per account + IP so it can't be
    // used to enumerate accounts or harvest names at scale, and it returns only an opaque id + the golf
    // display name (never credentials, email, rounds or any private data).
    if (path === "/api/account/find" && request.method === "GET") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const uname = normUser(url.searchParams.get("u"));
      if (!USERNAME_RE.test(uname)) return Response.json({ ok: true, found: false });
      const rl = await rateLimited(env, [
        { key: "find:acct:" + a.id, windowMs: 600000, max: 60 },
        { key: "find:ip:" + clientIp(request), windowMs: 600000, max: 120 },
      ], { required: true });
      if (rl.limited) return rlReject(rl);
      const rec: any = await (await credStub(env, uname).fetch("https://do/record")).json().catch(() => null);
      if (!rec || !rec.exists || !rec.accountId) return Response.json({ ok: true, found: false });
      // Their discoverability choice, and a block in either direction, answer like a name nobody has.
      const idn: any = rec.accountId === a.id ? await (await a.stub.fetch("https://do/ident")).json().catch(() => null) : null;
      const n = rec.accountId === a.id ? String(idn?.name || "").slice(0, 40) : await lookUp(env, a, String(rec.accountId), "username");
      if (n == null) return Response.json({ ok: true, found: false });
      const name = n || uname;
      return Response.json({ ok: true, found: true, id: rec.accountId, name, username: uname });
    }

    // Rotate the account secret — a GLOBAL sign-out (every device on the old secret is signed out; this
    // is NOT individual-device revocation). Recoverable + idempotent: the Worker drives both writes with
    // one new secret; UserProfile (authoritative) first, then the AccountCred copy. On a partial failure
    // the rotating device still holds a working secret and a retry converges — the account is never
    // permanently inaccessible.
    if (path === "/api/account/rotate-secret" && request.method === "POST") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const newSecret = genCode(24);
      // A stale proof (e.g. a concurrent rotation already won) returns a non-OK response, and a DO
      // failure throws — treat both as "nothing committed, retry" rather than crashing on .json().
      let rr: any = { ok: false };
      try { const rres = await a.stub.fetch("https://do/rotate", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ newSecret }) }); rr = rres.ok ? await rres.json().catch(() => ({ ok: false })) : { ok: false }; } catch { rr = { ok: false }; }
      if (!rr.ok) return Response.json({ ok: false, error: "Rotation failed — nothing changed; please retry." });
      // Best-effort cache sync. If it fails, login self-heals from the authoritative store, so it must
      // never fail the rotation the device just completed.
      let credSynced = true;
      if (rr.username) {
        try {
          const cs: any = await (await credStub(env, rr.username).fetch("https://do/setsecret", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ admin: true, secret: newSecret }) })).json();
          credSynced = !!cs.ok;
        } catch { credSynced = false; }
      }
      // credSynced=false ⇒ login would briefly return a stale secret until a retry re-syncs; the new
      // secret below already works on this device, so access is retained.
      acctLog(g4, a.id, "signed-out-everywhere", {});
      return Response.json({ ok: true, accountId: a.id, secret: newSecret, credSynced });
    }

    // Generate (or regenerate) one-time recovery codes for this account. Shown ONCE; only hashes are
    // stored, and regenerating invalidates all previous unused codes. Requires an existing username.
    if (path === "/api/account/recovery/generate" && request.method === "POST") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const me: any = await (await a.stub.fetch("https://do/me", { headers: { "x-secret": a.secret } })).json().catch(() => ({}));
      const uname = me && me.username ? normUser(me.username) : "";
      if (!uname) return Response.json({ ok: false, error: "Set a username and password first so recovery codes have an account to bind to." });
      const { codes, hashes } = await genRecoveryCodeSet(10);
      const r: any = await (await credStub(env, uname).fetch("https://do/setrecovery", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accountId: a.id, hashes }) })).json();
      if (!r.ok) return Response.json({ ok: false, error: "Could not store recovery codes." });
      // Caller shows these to the user ONCE and tells them to store them offline; they are not retrievable later.
      return Response.json({ ok: true, codes });
    }

    // Redeem a recovery code (lost password/device): username + code. Rate-limited and enumeration-safe
    // (identical response whether or not the username exists / code matches). On success the account
    // secret is rotated so any old sessions are invalidated, and the fresh secret is returned.
    // Redeem a recovery code: username + code + a NEW password. This is compromised-account recovery,
    // distinct from global sign-out: it (1) replaces the password (killing a compromised old password),
    // (2) rotates the account secret (killing old secrets/sessions), and (3) purges outstanding
    // device-link codes — so neither an old password nor an old secret regains access once complete.
    // Idempotent + recoverable via opId: a lost response is safe to retry without wasting a code.
    if (path === "/api/account/recovery/redeem" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const uname = normUser(b.username);
      const code = String(b.code || "");
      const newPassword = String(b.newPassword || "");
      const opId = String(b.opId || "") || genCode(18);
      const rl = await rateLimited(env, [
        { key: "recover:user:" + uname, windowMs: 3600000, max: 10 },
        { key: "recover:ip:" + clientIp(request), windowMs: 3600000, max: 30 },
      ], { required: true });
      if (rl.limited) return rlReject(rl);
      const fail = () => Response.json({ ok: false, error: "That username and recovery code didn't match." });
      if (!uname || !code) return fail();
      if (newPassword.length < 6) return Response.json({ ok: false, error: "Choose a new password of at least 6 characters." });
      const providedHash = await hashRecoveryCode(code);
      const np = await hashPassword(newPassword);
      // Consume the code + set the new password atomically in the credential DO (idempotent by opId).
      const red: any = await (await credStub(env, uname).fetch("https://do/redeemrecovery", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ providedHash, opId, pwHash: np.hash, pwSalt: np.salt, pwVer: np.pwVer }) })).json().catch(() => ({ ok: false }));
      if (!red.ok || !red.accountId) return fail();
      // Rotate the account secret (proof = the current authoritative secret) so old secrets die, then
      // refresh the credential cache and purge device-link codes. All idempotent on a retry.
      const prof = env.USER_PROFILE.get(env.USER_PROFILE.idFromName(red.accountId));
      const cur: any = await (await prof.fetch("https://do/currentsecret")).json().catch(() => ({}));
      const newSecret = genCode(24);
      // Treat a thrown or non-OK rotate as "not committed" so recovery reports a clean retryable status
      // rather than crashing or falsely succeeding.
      let rr: any = { ok: false };
      try { const rres = await prof.fetch("https://do/rotate", { method: "POST", headers: { "x-secret": String(cur.secret || ""), "content-type": "application/json" }, body: JSON.stringify({ newSecret }) }); rr = rres.ok ? await rres.json().catch(() => ({ ok: false })) : { ok: false }; } catch { rr = { ok: false }; }
      // If rotation didn't commit, recovery is NOT complete — the old secret would still work. Report a
      // retryable status (the password is already changed and the code is bound to this opId, so a retry
      // with the same opId resumes without consuming another code and completes the rotation).
      if (!rr.ok) return Response.json({ ok: false, retry: true, opId, error: "Recovery interrupted — retry with the same code and opId." });
      // Best-effort after the authoritative rotation. A residual link code is harmless (it maps to the
      // now-rotated old secret), and the cache self-heals on login — so neither may fail the recovery.
      try { await credStub(env, uname).fetch("https://do/setsecret", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ admin: true, secret: newSecret }) }); } catch { /* login self-heals */ }
      try { await catalog(env).fetch("https://do/linkpurge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: red.accountId }) }); } catch { /* residual link maps to the dead old secret */ }
      return Response.json({ ok: true, accountId: red.accountId, secret: newSecret });
    }

    // ---- Organizations (course accounts; authoritative membership in the Organization DO) ----
    // Every management call authenticates the account, then delegates to the Org DO with the PROVEN
    // actor id in x-actor. The DO reads the role live and enforces the action — no cached roles here.
    const orgStub = (orgId: string) => env.ORG!.get(env.ORG!.idFromName(orgId));
    bindAliasStore(env.ORG); // [INTEL8] protected per-club staff aliases (club key in the Org DO)
    // F — load an org's pace rounds for the live/TV/report routes: OWNED outings and tournaments (org event
    // index; resource-level ownership + sandbox-environment checks on every round) and F2 SHARED rounds
    // (everyday / league rounds attached by their host, Ryder Cups attached by their commissioner). A shared
    // round is read only while ITS OWN consent record still names this org (re-verified on every read), only
    // in the org's environment, and only its score-submission stamps are used (never positions). Every round
    // carries `src`; shared rounds carry `paceOnly` (callers that answer a client strip them to paceOnlyState).
    // [WS-CID consent] self-heal: the round / Cup itself says it is no longer shared with this club (its own consent
    // record is authoritative) but the club still lists it — e.g. the withdrawal's club-side step was interrupted.
    // Complete the club-side withdrawal (tombstone + idempotent purge) in the background.
    const healLink = (orgId: string, code: string) => {
      ctx.waitUntil(orgStub(orgId).fetch("https://do/pace-link-remove", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) }).then(() => {}).catch(() => {}));
    };
    // CUP9 — state + positions + progress of one scoring object in a single Durable Object request (GolfRound /pace-read).
    const paceRead = async (stub: any, opt: { positions: boolean; progress: boolean }): Promise<{ state: any; positions: any; progress: any; ended?: boolean } | null> => {
      const r = await stub.fetch(`https://do/pace-read?pos=${opt.positions ? 1 : 0}&prog=${opt.progress ? 1 : 0}`);
      if (!r.ok) return null;
      const d: any = await r.json().catch(() => null);
      return d?.ok ? d : null;
    };
    const loadOrgRounds = async (orgId: string, orgEnv: string, events: any[], opt: { positions: boolean; progress: boolean; links?: any[]; since?: number; until?: number; sim?: any }) => {
      const now = Date.now();
      const STALE_MS = 120000, FRESH_MS = 45000; // F2 freshness: >STALE dropped; ≤FRESH shown "live"
      // [INTEL-NAV] each scoring object once, even when the event index lists its code twice (outing + tournament).
      const evSeen = new Set<string>();
      const evList = events.filter((e: any) => (e.type === "outing" || e.type === "tournament") && !evSeen.has(String(e.code || "").toUpperCase()) && !!evSeen.add(String(e.code || "").toUpperCase()));
      const owned = await Promise.all(evList.map(async (e: any) => {
        try {
          const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(e.code)));
          const pk = await paceRead(stub, opt); // CUP9: one request (was state + positions + progress)
          if (!pk) return null;
          const st: any = pk.state;
          if (String(st.orgId || "") !== orgId) return null; // resource-level ownership check
          if (String(st.env || "prod") !== orgEnv) return null; // F3: environment must match the org (sandbox isolation)
          const positions: Record<string, any> = {};
          if (opt.positions) try {
            const raw = pk.positions || {};
            // F2 — server-authoritative freshness: drop fixes past the stale window and annotate age, so a
            // precise coordinate never surfaces as "live" after updates stop. A fix with no usable server time
            // is dropped outright (never treated as age 0 / fresh).
            for (const [pid, p] of Object.entries<any>(raw)) {
              const ts = Number(p?.ts);
              if (!Number.isFinite(ts) || ts <= 0) continue;
              const ageMs = now - ts;
              if (ageMs <= STALE_MS && ageMs >= -5000) positions[pid] = { lat: p.lat, lng: p.lng, hole: p.hole, acc: p.acc, ts, ageMs, fresh: ageMs <= FRESH_MS };
            }
          } catch { /* */ }
          let progress: Record<string, any> = {};
          let idents: Record<string, string> = {}; // [INTEL-NAV]
          if (opt.progress) try { const pj: any = pk.progress || {}; progress = pj.groups || {}; idents = pj.idents || {}; } catch { /* */ }
          // P5 — the scheduled start (org event index) rides along so pace is computed against the real tee
          // time; absent ⇒ pace is reported as unknown rather than invented.
          const src: PaceSource = e.type === "tournament" || st.tournament ? "tournament" : "outing";
          const out: any[] = [{ code: e.code, name: e.name, outing: true, env: e.env, startsAt: e.startsAt ?? null, createdAt: e.createdAt ?? st.createdAt ?? null, state: st, positions, progress, src, ...(pk.ended ? { ended: true } : {}), _ref: String(e.code).toUpperCase(), _auth: 2, _ids: identTokens(idents) }];
          // [INTEL-NAV] a multi-round tournament plays rounds 2..N in their own scoring objects (`<code>R<n>`); each
          // round is its own projection, counted once, with the parent's entry identities (pids are stable).
          // [INTEL8] every child round the tournament has (its own round count, hard cap TOUR_CHILD_MAX), read in parallel.
          const nR = src === "tournament" ? Math.min(TOUR_CHILD_MAX, Number(st.tourRounds) || 1) : 1;
          const kids = await Promise.all(childCodes(String(e.code), nR).map(async ({ n, code: cc }) => {
            try {
              const cs = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(cc));
              const ck = await paceRead(cs, opt); if (!ck) return null; // CUP9
              const ct: any = ck.state;
              if (String(ct.orgId || "") !== orgId || String(ct.env || "prod") !== orgEnv || String(ct.tourParent || "").toUpperCase() !== String(e.code).toUpperCase() || !(ct.players || []).length) return null;
              const cpos: Record<string, any> = {};
              if (opt.positions) try { const raw = ck.positions || {}; for (const [pid, p] of Object.entries<any>(raw)) { const ts = Number(p?.ts); if (!Number.isFinite(ts) || ts <= 0) continue; const ageMs = now - ts; if (ageMs <= STALE_MS && ageMs >= -5000) cpos[pid] = { lat: p.lat, lng: p.lng, hole: p.hole, acc: p.acc, ts, ageMs, fresh: ageMs <= FRESH_MS }; } } catch { /* */ }
              let cprog: Record<string, any> = {};
              if (opt.progress) try { cprog = (ck.progress || {}).groups || {}; } catch { /* */ }
              return { code: cc, name: `${e.name || "Tournament"} · Round ${n}`, outing: true, env: e.env, startsAt: ct.startsAt ?? null, createdAt: ct.createdAt ?? null, state: ct, positions: cpos, progress: cprog, src, ...(ck.ended ? { ended: true } : {}), _ref: cc, _auth: 2, _ids: identTokens(idents) };
            } catch { return null; } // a child that cannot be read is skipped, never invented
          }));
          for (const k of kids) if (k) out.push(k);
          return out;
        } catch { return null; }
      }));
      // [INTEL-NAV x COURSE-COMP] a club-owned Ryder Cup (owner marker names THIS club, same env) is the club's own event:
      // it feeds the board like an owned outing, without a separate share. Same Cup projection and the same privacy
      // rules as a shared Cup (pace-only: "Match N", no names, scores or GPS); the same `_ref` as its shared projection,
      // so a commissioner who ALSO attached it is counted once (owned wins).
      const cupSeen = new Set<string>();
      const clubCups = await Promise.all(events.filter((e: any) => e.type === "cup" && !cupSeen.has(String(e.code || "").toUpperCase()) && !!cupSeen.add(String(e.code || "").toUpperCase())).slice(0, 20).map(async (e: any) => {
        try {
          const code = String(e.code).toUpperCase();
          const cs = env.CUP_EVENT.get(env.CUP_EVENT.idFromName(code));
          const ow: any = await (await cs.fetch("https://do/__owner", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json().catch(() => null);
          const o = ow?.ok ? normOwner(ow.owner) : null;
          if (!o || o.kind !== "facility" || o.facilityId !== orgId || (ow.env === "test" ? "test" : "prod") !== orgEnv) return null;
          const d: any = await (await cs.fetch("https://do/pace-progress")).json();
          if (!d?.ok) return null;
          const rs0 = cupFieldRounds(d.state, d.progress || {}, code);
          const cupIds = cupIdentTokens(rs0);
          const rs = rs0.map((x: any) => ({ ...x, createdAt: x.createdAt ?? e.createdAt ?? null, _ref: `cup:${code}#${x.name}`, _auth: 2, _ids: cupIds, _club: true }));
          return opt.since ? rs.filter((r) => (Number(r.createdAt) || 0) >= opt.since! || Object.values<any>(r.progress || {}).some((p) => (Number(p?.upd) || 0) >= opt.since!) || Object.keys(r.state?.scores || {}).length > 0) : rs;
        } catch { return null; }
      }));
      // [P15-LIVE] a league the club runs: the rounds its golfers started from a league week. The same rule as the club's own
      // Ryder Cup: pace-only (no names, no scores, no location) and no separate share. The league names this club as its
      // owner, and each round names this league and this club itself; anything else is left out.
      const lgSince = Math.max(opt.since || 0, opt.positions ? now - 24 * 3600_000 : 0);
      const clubLeagues = await Promise.all([...new Set(events.filter((e: any) => e.type === "league").map((e: any) => String(e.code || "").toUpperCase()))].slice(0, 20).map(async (code) => {
        try {
          const d: any = await (await env.LEAGUE.get(env.LEAGUE.idFromName(code)).fetch("https://do/__live", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ since: lgSince, until: opt.until }) })).json().catch(() => null);
          const o = d?.ok ? normOwner(d.owner) : null;
          if (!o || o.kind !== "facility" || o.facilityId !== orgId || (d.env === "test" ? "test" : "prod") !== orgEnv) return null;
          const read = await Promise.all((d.rounds || []).map(async (x: any) => { try { return { x, pk: await paceRead(env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(x.code))), { positions: false, progress: true }) }; } catch { return { x, pk: null }; } }));
          const out: any[] = []; const next: Record<string, number> = {};
          for (const { x, pk } of read) {
            const st: any = pk?.state;
            if (!st || st.roundType !== "league" || String(st.lgStart?.code || "").toUpperCase() !== code || String(st.orgId || "") !== orgId || String(st.env || "prod") !== orgEnv) continue;
            const tag = "L" + (await sha256Hex("lglive:" + orgId + ":" + x.code)).slice(0, 5).toUpperCase(), first = next[x.eventId] || 1;
            const r = leagueFieldRound({ league: code, name: [d.name || "League", st.lgStart?.eventName || st.lgStart?.date].filter(Boolean).join(" · "), tag, first, state: st, progress: (pk!.progress || {}).groups || {} });
            next[x.eventId] = first + r.groups;
            out.push({ ...r.round, ...(pk!.ended ? { ended: true } : {}), _ref: String(x.code).toUpperCase(), _ev: `lg:${code}:${x.eventId}`, _auth: 2, _club: true, _ids: { ...(x.ids || {}), ...identTokens((pk!.progress || {}).idents) } });
          }
          return out;
        } catch { return null; }
      }));
      const links = (opt.links || []).slice(-80);
      const shared = await Promise.all(links.map(async (l: any) => {
        try {
          const code = String(l.code || "").toUpperCase();
          if (l.type === "cup") {
            if (orgEnv !== "prod") return null; // Cups are production-only: never on a sandbox club's board
            const d: any = await (await env.CUP_EVENT.get(env.CUP_EVENT.idFromName(code)).fetch("https://do/pace-progress")).json();
            if (!d?.ok || d.attach?.orgId !== orgId) { if (d?.ok) healLink(orgId, code); return null; } // commissioner's consent must name THIS club
            const rs0 = cupFieldRounds(d.state, d.progress || {}, code);
            const cupIds = cupIdentTokens(rs0); // [INTEL-NAV]
            const rs = rs0.map((x: any) => ({ ...x, _ref: `cup:${code}#${x.name}`, _auth: 1, _real: code, _ids: cupIds }));
            return opt.since ? rs.filter((r) => (Number(r.createdAt) || 0) >= opt.since! || Object.values<any>(r.progress || {}).some((p) => (Number(p?.upd) || 0) >= opt.since!)) : rs;
          }
          const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
          const sk = await paceRead(stub, { positions: false, progress: true }); // CUP9: one request
          if (!sk) return null;
          const st: any = sk.state;
          // [INTEL-NAV] a private outing (no organizing club) may be shared by its organizer; club-owned events never.
          // [INTEL-NAV x COURSE-COMP] a golfer-organized (private) tournament is eligible too, by its organizer's consent.
          if ((st.outing && (st.orgId || st.tourParent || (st.tournament && ownerOf("tournament", st).kind !== "golfer"))) || String(st.env || "prod") !== orgEnv) return null;
          const pr: any = sk.progress || {};
          if (!pr?.ok || pr.attach?.orgId !== orgId) { if (pr?.ok) healLink(orgId, code); return null; } // host's consent must name THIS club
          if (opt.since && (Number(st.createdAt) || 0) < opt.since && !Object.values<any>(pr.groups || {}).some((p) => (Number(p?.upd) || 0) >= opt.since!)) return null;
          const src: PaceSource = pr.attach.src === "league" ? "league" : st.tournament ? "tournament" : st.outing ? "outing" : "everyday";
          const t = new Date(Number(st.createdAt) || now);
          // [INTEL-NAV] score-submission stamps only, none from before the share (a private outing also records GPS
          // arrivals for its organizer; golfers never consented to give those to a club).
          const prog = sharedProgress(pr.groups || {}, Number(pr.attach.at) || 0);
          const head = { code, name: `${src === "league" ? "League round" : src === "tournament" ? "Private tournament" : src === "outing" ? "Private outing" : "Everyday group"} · ${t.toISOString().slice(0, 10)}`, startsAt: null, createdAt: st.createdAt ?? null, state: st, positions: {}, progress: prog, src, paceOnly: true, ...(sk.ended ? { ended: true } : {}), _ref: code, _auth: 1, _real: code, _ids: identTokens(pr.idents) };
          // CUP9 — a privately organized multi-round tournament plays rounds 2..N in child objects (`<code>R<n>`). They
          // ride on the organizer's ONE consent for the parent: same club, same consent window (score stamps from
          // the parent's share time on only), pace-only, the parent's entry identities (pids are stable across rounds),
          // and they leave the board with the parent (withdrawal / detach / mid-flight re-check, by `_parent`).
          if (src !== "tournament" || !st.tournament || st.orgId) return [head];
          const kids = await Promise.all(childCodes(code, Math.min(TOUR_CHILD_MAX, Number(st.tourRounds) || 1)).map(async ({ n, code: cc }) => {
            try {
              const ck = await paceRead(env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(cc)), { positions: false, progress: true });
              const ct: any = ck?.state;
              if (!ct || String(ct.tourParent || "").toUpperCase() !== code || ct.orgId || String(ct.env || "prod") !== orgEnv || !(ct.players || []).length) return null;
              const cprog = sharedProgress((ck!.progress || {}).groups || {}, Number(pr.attach.at) || 0);
              if (opt.since && (Number(ct.createdAt) || 0) < opt.since && !Object.values<any>(cprog).some((p) => (Number(p?.upd) || 0) >= opt.since!)) return null;
              return { code: cc, name: `Private tournament · Round ${n} · ${new Date(Number(ct.createdAt) || now).toISOString().slice(0, 10)}`, startsAt: null, createdAt: ct.createdAt ?? null, state: ct, positions: {}, progress: cprog, src, paceOnly: true, _ref: cc, _auth: 1, _real: cc, _parent: code, _ids: identTokens(pr.idents) };
            } catch { return null; } // unreadable child: skipped, never invented
          }));
          return [head, ...kids.filter(Boolean)];
        } catch { return null; }
      }));
      // [INTEL-NAV] every format through one de-duplication: each scoring object, group and golfer counted once.
      // P13 (workstream D) — simulated course activity: added ONLY to the GS2 Test Golf Club's own field, in the test
      // environment, while its staff have it switched on. It is computed from the clock (no round exists), so it can
      // reach nothing but the three test-club views that call this loader.
      const simEntries = orgId === SANDBOX_ORG_ID && orgEnv === "test" ? simRounds(normSim(opt.sim), now) : [];
      const dd = projectionDedup(resolveFacilities([...owned, ...clubCups, ...clubLeagues, ...shared, simEntries].filter(Boolean).flat() as any[]) as IntelRound[]);
      const all: any = dd.rounds; all._dedup = dd.info;
      return all as any[];
    };
    // F2 — what a client may receive for a round: owned rounds as before; shared rounds reduced to the
    // pace-only view (no names, scores or coordinates).
    const clientRounds = (rounds: any[]) => rounds.map((r: any) => r.paceOnly ? { code: r.code, name: r.name, src: r.src, paceOnly: true, ...(r.simulated ? { simulated: true } : {}), ...(r.ended ? { ended: true } : {}), createdAt: r.createdAt ?? null, facility: r.facility, startsAt: null, state: paceOnlyState(r.state), positions: {}, progress: r.progress || {}, also: r._also || {}, maybe: r._maybe || {} } : { ...stripPrivate(r), also: r._also || {}, maybe: r._maybe || {} }); // [INTEL-NAV] server-only `_` fields never leave [INTEL8] maybe = unproven association
    // F-D/F2 — tracking numbers for every group on the board, with each group's latest activity so the
    // registry releases a number only after 36 h of inactivity (see assignTracking).
    const tvAssign = async (orgId: string, rounds: any[]): Promise<Record<string, number>> => {
      const keys = tvKeys(rounds, Date.now());
      if (!keys.length) return {};
      try { const d: any = await (await orgStub(orgId).fetch("https://do/tv-assign", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ keys }) })).json(); return d.map || {}; } catch { return {}; }
    };
    // [WS-CID consent] in-flight re-check: a board / TV / report read captured the org's withdrawal epoch when it
    // started; right before responding it drops every round withdrawn since (a withdrawal that landed while the read
    // was building its payload). TEST_MODE seam `x-test-midflight-withdraw: CODE` withdraws CODE mid-read.
    // P16 (review) — a staff report also gives the reader (`acct`): the same single read says whether they are still staff.
    // `may` is null when that could not be learned; the report is then not sent. Nothing is awaited after this.
    // P18A — also for the board and the displays, with the role itself (`role`): what a viewer may not see is decided from it, never from the role
    // read before the rounds. `tv` is the display's own key: a key that was changed or switched off in between ends the answer as well.
    const lastCheck = async (orgId: string, epoch0: number, rounds: any[], req: Request, who: { acct?: string; tv?: string }): Promise<{ rounds: any[]; may: boolean | null; role: any }> => {
      await testHold(env, req);
      const mid = (env as any).TEST_MODE === "1" ? String(req.headers.get("x-test-midflight-withdraw") || "").toUpperCase() : "";
      const shut = (env as any).TEST_MODE === "1" ? String(req.headers.get("x-test-midflight-close") || "") : ""; // the same seam: the club stops accepting mid-read
      if (shut) await orgFwd(orgId, "/pace-settings", shut, { acceptShared: false }).catch(() => null);
      if (mid) await orgStub(orgId).fetch("https://do/pace-link-remove", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: mid }) }).catch(() => null);
      const fire = (env as any).TEST_MODE === "1" ? String(req.headers.get("x-test-midflight-revoke") || "") : ""; // "<owner>:<staff member>": the owner removes them mid-read
      if (fire) await orgFwd(orgId, "/revoke", fire.split(":")[0], { accountId: fire.split(":")[1] }).catch(() => null);
      try {
        const d: any = await (await orgStub(orgId).fetch(`https://do/pace-wd-since?epoch=${Number(epoch0) || 0}${who.acct ? `&acct=${encodeURIComponent(who.acct)}` : ""}${who.tv ? `&tv=${encodeURIComponent(who.tv)}` : ""}`)).json();
        if (!d?.ok) throw new Error("recheck"); // an answer that is not one is no permission
        const gone = new Set<string>((d?.codes || []).map((c: any) => String(c).toUpperCase()));
        return { may: typeof d.may === "boolean" ? d.may : null, role: typeof d.role === "string" ? d.role : null, rounds: gone.size ? rounds.filter((r: any) => r._club || (!gone.has(String(r.code || "").toUpperCase()) && !gone.has(String(r._parent || "").toUpperCase()))) : rounds }; // CUP9: a private tournament's child rounds leave with it // [INTEL-NAV] a club-owned Cup needs no share
      } catch { return { may: null, role: null, rounds: rounds.filter((r: any) => !r.paceOnly || r._club) }; } // re-check unavailable: fail closed for shared rounds
    };
    const notStaff = (may: boolean | null) => (may === true ? null : may === false ? Response.json({ ok: false, error: "forbidden" }, { status: 403, headers: { "cache-control": "no-store" } }) : Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } }));
    /** P18A — the event a staff action names, as the board has it: its groups, its holes, which groups have started. Null: no such event on this club's
     *  course. The same loader as the board, so ownership, environment and consent are the same rules. */
    const knownField = async (orgId: string, acct: string, b: any): Promise<any> => {
      const code = String(b?.code || "").toUpperCase(), par = (/^([A-Z0-9]{3,12})R[2-8]$/.exec(code) || [])[1]; if (!code) return null;
      const v: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": acct } })).json().catch(() => null); if (!v?.ok || !can(v.role, "runField")) return null; // (the club refuses it in its own words)
      const ev: any[] = v.events || [], mine = ev.filter((e) => { const c = String(e?.code || "").toUpperCase(); return c === code || c === par; }), links = (v.paceLinks || []).filter((l: any) => { const c = String(l?.code || "").toUpperCase(); return c === code || c === par; });
      const all = await loadOrgRounds(orgId, v.org?.env || "prod", mine, { positions: false, progress: true, links, since: links.length || mine.some((e) => e.type !== "league") ? undefined : Date.now() - 24 * 3600_000, sim: v.sim }), here = all.filter((r: any) => String(r.code || "").toUpperCase() === code); if (!here.length) return null;
      const g = new Set<string>(), on = new Set<string>(), h = new Set<number>(), asked = new Set<string>((Array.isArray(b?.groups) ? b.groups : [b?.group]).map(String)), over: boolean[] = [];
      for (const r of here) { const st = r.state || {}, own = new Set<string>(); for (const p of st.players || []) { const k = p?.group != null && p.group !== "" ? String(p.group) : "\u2014"; own.add(k); g.add(k); if (r.progress?.[k]?.first || Object.keys(r.progress?.[k]?.h || {}).length || Object.keys(st.scores?.[p.id] || {}).length) on.add(k); }
        if ([...own].some((k) => asked.has(k))) { const nums = layoutOf(st.course).holes.map((x) => x.num); for (const n of nums.length ? nums : Array.from({ length: 18 }, (_, i) => i + 1)) h.add(n); over.push(roundOver(r)); } }
      return { groups: [...g], started: [...on], holes: [...h], over: over.length > 0 && over.every(Boolean), club: here.some((r: any) => r._club === true) };
    };
    /** What was read or numbered before the re-check, without the rounds the re-check took out: a round that has left
     *  leaves no mark, sighting, tracking number or link in the same answer either. Keys are "<code>:<group>". */
    const leftOut = (before: any[], after: any[]) => { const left = new Set(after.map((r: any) => r?.code)), out = new Set<string>(before.map((r: any) => String(r?.code || "")).filter((c) => c && !left.has(c)));
      return { keys: <T,>(m: Record<string, T> | null | undefined): Record<string, T> => (out.size ? Object.fromEntries(Object.entries(m || {}).filter(([k]) => !out.has(k.slice(0, k.indexOf(":"))))) as Record<string, T> : m || {}),
        links: (l: any[]) => (out.size ? (l || []).filter((x: any) => !out.has(String(x?.code || ""))) : l || []) }; };
    const orgFwd = (orgId: string, sub: string, actorId: string, bodyObj?: any) =>
      orgStub(orgId).fetch("https://do" + sub, { method: "POST", headers: { "x-actor": actorId, "content-type": "application/json" }, body: JSON.stringify(bodyObj || {}) });

    // ---- Tournaments (T0/T1) — additive, self-contained routes (worker/tournamentRoutes.ts) ----
    // P12 final (H) — entitlement gate for everything a club CREATES (outing, tournament, club league, club Ryder Cup).
    // Asked only for a signed-in member of that club: anyone else falls through to the route's own 401 / 403, so a
    // club's entitlement state is never disclosed to another tenant. The test club is not gated here.
    { const em = request.method === "POST" && env.ORG ? path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/(outing|tournament|league|cup)$/) : null;
      if (em && em[1] !== SANDBOX_ORG_ID) {
        const ea = await accountAuth(env, request);
        const mem = ea ? await facilityMember(env, em[1], ea.id) : null;
        if (mem && mem.role && !(await entitled(env, "org:" + em[1], "course.management")).granted) return notEntitled("course.management");
      } }
    { const del = await handleCompDelete(request, env, ctx, path, { accountAuth }); if (del) return del; } // P15-E
    { const cr = await handleCourseData(path, request, env, { accountAuth: (r) => accountAuth(env, r), qa: (id) => courseQa(env, id, null, false), scan: () => readCourseCard(env, request, ctx),
        catalog: (p, b) => catalog(env).fetch(`https://do/${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }), limited: async (key, windowMs, max) => (await rateLimited(env, [{ key, windowMs, max }], { required: true })).limited, map: (id, lay) => golferMap(env, ctx, id, lay) }); if (cr) return cr; } // the club's own course (worker/courseAccess.ts)
    { const rp = await handleRepeat(request, env, ctx, path, { accountAuth, createRound, courseGate: competitionCourseGate, contained: env.CONTAINMENT === "1" }); if (rp) return rp; } // P18 M6
    { const fr = await handleFacilityCompApi(request, env, ctx, path, { accountAuth, createRound, courseGate: competitionCourseGate }); // COURSE-COMP — club leagues/Cups, private tournaments
      // [INTEL-NAV] the staff alias scrub covers the facility routes too: any golfer-shared code that ever reached a
      // facility response leaves as the club's alias (the club's own indexed codes are kept: the console needs them).
      const fOrg = fr && fr.ok && path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/(league|cup|competitions)(\/|$)/);
      if (fr && fOrg) {
        const txt = await fr.text();
        try { const pv: any = await (await orgStub(fOrg[1]).fetch("https://do/get", { headers: { "x-actor": String(request.headers.get("x-account-id") || "") } })).json().catch(() => ({})); // account verified by the facility route (fr.ok)
          return Response.json(scrubCodes(JSON.parse(txt), await aliasMap(fOrg[1], pv?.paceLinks || [], pv?.events)), { status: fr.status, headers: { "cache-control": "no-store" } });
        } catch { return new Response(txt, { status: fr.status, headers: { "content-type": "application/json", "cache-control": "no-store" } }); }
      }
      if (fr) return fr; }
    { const tr = await handleTournamentApi(request, env, ctx, path, { accountAuth, createRound, courseGate: competitionCourseGate }); if (tr) return tr; }

    // ================= A.2b — public (no-login) registration + self-management =================
    // No account login. Protected by fail-closed per-IP AND per-code rate limiting, strict input
    // limits, a signup link that resolves through the Organization DO (routing, not authorization), and
    // AUTHORITATIVE verification against the GolfRound object (orgId/env/outing + current signup
    // hash/generation) — never relying solely on the Org routing copy (F2). The scoring join code is
    // never exposed to the client: the client gets an opaque `pub` locator. Management/recovery use the
    // client-held secret in an Authorization header and work independently of the signup link (F1).
    const regEnabled = () => env.ORG && (env.COURSE_MGMT === "pilot" || env.COURSE_MGMT === "ga");
    // A.2f-F3 — EMERGENCY CONTAINMENT. The safe recovery for a registration incident is NOT a rollback to the
    // pre-registration baseline (which does not enforce managed-outing scoring restrictions); it is redeploying
    // THIS registration-aware build with CONTAINMENT=1. Containment DISABLES new registration intake (public
    // signup + opening/rotating a registration link) while every scoring-authorization guard — managed self-
    // join block, credential gating, retired-event denial, revoked-device exclusion, GPS authorization — stays
    // enforced at the Durable Object boundary (those are data-driven and independent of this flag). Persisted
    // data and acknowledged scores are untouched; personal golf, independent outings and Ryder Cup are
    // unaffected (they never use registration). Containment is reversible by clearing the flag and redeploying.
    const contained = () => env.CONTAINMENT === "1";
    // Pilot cannot enable ANONYMOUS PRODUCTION registration (F2): in pilot only test-env outings are
    // publicly reachable; production registration opens only at GA. Sandbox (env=test) is always allowed.
    const publicEnvAllowed = (evEnv: string) => evEnv === "test" || env.COURSE_MGMT === "ga";
    const bearer = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const nostore = { "cache-control": "no-store" } as const;
    // Authoritatively verify a resolved round IS the expected outing (orgId/env/outing) on the GolfRound
    // object itself, not just the Org routing copy.
    const grOwns = (pc: any, orgId: string, evEnv: string) => pc && pc.outing === true && String(pc.orgId || "") === orgId && String(pc.env || "prod") === evEnv;

    // Resolve a signup link → public, PII-free event info for the signup page. Opaque `pub` locator; no
    // scoring code. Validates the AUTHORITATIVE current signup hash/generation (not merely enabled).
    if (path === "/api/reg/resolve" && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      if ((await rateLimited(env, [{ key: "regresolve:ip:" + clientIp(request), windowMs: 300000, max: 300 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const linkStr = String(b?.regLinkId || "");
      if (linkStr.length > 400) return Response.json({ ok: false, error: "bad-link" }, { status: 400, headers: nostore });
      const parsed = parseRegLinkId(linkStr);
      if (!parsed || parsed.orgId.length > 64) return Response.json({ ok: false, error: "bad-link" }, { status: 400, headers: nostore });
      const secretHash = await sha256Hex(parsed.secret);
      const res: any = await (await orgStub(parsed.orgId).fetch("https://do/reg-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secretHash }) })).json();
      if (!res.ok) return Response.json({ ok: false, error: "not-open" }, { status: 404, headers: nostore });
      if (!publicEnvAllowed(String(res.env))) return Response.json({ ok: false, error: "not-open" }, { status: 404, headers: nostore });
      // per-code limit (shared-venue Wi-Fi: many page loads from one IP are legitimate; this bounds a
      // single outing without blocking a crowd on one network).
      if ((await rateLimited(env, [{ key: "regresolve:code:" + res.code, windowMs: 300000, max: 1200 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(res.code));
      // AUTHORITATIVE signup-secret + generation check on the GolfRound object.
      const vs: any = await (await grStub.fetch("https://do/reg/verify-signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ signupSecret: parsed.secret }) })).json();
      if (!vs.ok || !grOwns(vs, parsed.orgId, String(res.env))) return Response.json({ ok: false, error: "not-open" }, { status: 404, headers: nostore });
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      if (!pc.enabled || !grOwns(pc, parsed.orgId, String(res.env))) return Response.json({ ok: false, error: "not-open" }, { status: 404, headers: nostore });
      return Response.json({ ok: true, event: {
        orgId: parsed.orgId, pub: res.pub, env: res.env,
        brand: await roundBrand(env, res.code), // GAP3: the event's title banner and leaderboard sponsor (public already)
        name: res.name || pc.outingName || pc.courseName || "Outing",
        schedule: { startsAt: res.startsAt ?? null, tz: res.tz ?? null },
        config: { mode: pc.mode, teamSize: pc.teamSize, collectEmail: pc.collectEmail, collectPhone: pc.collectPhone,
          deadline: pc.deadline, waitlist: pc.waitlist, autoFill: !!pc.autoFill, capacity: pc.capacity, spotsRemaining: pc.spotsRemaining,
          counts: pc.counts, formats: pc.formats, courseName: pc.courseName },
      } }, { headers: nostore });
    }

    // Public signup. Client generates + persists a strong mgmt secret + idemKey BEFORE submit; we store
    // only hashes. Returns an OPAQUE locator {orgId, pub} — never the scoring code.
    if (path === "/api/reg/signup" && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      if (contained()) return Response.json({ ok: false, error: "registration-contained" }, { status: 503, headers: nostore }); // A.2f-F3 — no new registration intake under containment
      if ((await rateLimited(env, [{ key: "regsignup:ip:" + clientIp(request), windowMs: 3600000, max: 200 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const linkStr = String(b?.regLinkId || "");
      if (linkStr.length > 400) return Response.json({ ok: false, error: "bad-link" }, { status: 400, headers: nostore });
      const parsed = parseRegLinkId(linkStr);
      if (!parsed || parsed.orgId.length > 64) return Response.json({ ok: false, error: "bad-link" }, { status: 400, headers: nostore });
      // strict input limits (types + bounded sizes; GolfRound re-validates authoritatively)
      if (typeof b.idemKey !== "string" || b.idemKey.length < 16 || b.idemKey.length > 200) return Response.json({ ok: false, error: "bad-idem" }, { status: 400, headers: nostore });
      if (typeof b.mgmtSecret !== "string" || b.mgmtSecret.length < 24 || b.mgmtSecret.length > 200) return Response.json({ ok: false, error: "bad-secret" }, { status: 400, headers: nostore });
      if (!Array.isArray(b.golfers) || b.golfers.length < 1 || b.golfers.length > 8) return Response.json({ ok: false, error: "bad-golfers" }, { status: 400, headers: nostore });
      if (b.teamName != null && (typeof b.teamName !== "string" || b.teamName.length > 80)) return Response.json({ ok: false, error: "bad-team" }, { status: 400, headers: nostore });
      if (b.kind != null && b.kind !== "individual" && b.kind !== "team") return Response.json({ ok: false, error: "bad-kind" }, { status: 400, headers: nostore });
      for (const g of b.golfers) { if (!g || typeof g !== "object" || typeof g.name !== "string" || g.name.length > 60 || (g.email != null && (typeof g.email !== "string" || g.email.length > 120)) || (g.phone != null && (typeof g.phone !== "string" || g.phone.length > 24))) return Response.json({ ok: false, error: "bad-golfer-field" }, { status: 400, headers: nostore }); }
      const secretHash = await sha256Hex(parsed.secret);
      const res: any = await (await orgStub(parsed.orgId).fetch("https://do/reg-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ secretHash }) })).json();
      if (!res.ok) return Response.json({ ok: false, error: "not-open" }, { status: 404, headers: nostore });
      if (!publicEnvAllowed(String(res.env))) return Response.json({ ok: false, error: "not-open" }, { status: 404, headers: nostore });
      if ((await rateLimited(env, [{ key: "regsignup:code:" + res.code, windowMs: 3600000, max: 500 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(res.code));
      const vs: any = await (await grStub.fetch("https://do/reg/verify-signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ signupSecret: parsed.secret }) })).json();
      if (!vs.ok || !grOwns(vs, parsed.orgId, String(res.env))) return Response.json({ ok: false, error: "not-open" }, { status: 404, headers: nostore });
      const out: any = await (await grStub.fetch("https://do/reg/create", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ idemKey: b.idemKey, mgmtSecret: b.mgmtSecret, signupSecret: parsed.secret, teamName: b.teamName ?? null, golfers: b.golfers, kind: b.kind, isStaff: false }),
      })).json();
      if (!out.ok) {
        const status = out.error === "idem_conflict" ? 409 : out.error === "closed" || out.error === "rotated" ? 404 : 400; // 409 for conflicting idem reuse (F4)
        return Response.json({ ok: false, error: out.error || "failed", field: out.field, reason: out.reason }, { status, headers: nostore });
      }
      await noteEvent(await accountAuth(env, request).catch(() => null), { key: "o:" + String(res.pub).slice(0, 80), kind: "outing", orgId: parsed.orgId, pub: res.pub, regId: out.regId }); // P14-C: a signed-in golfer sees it in Schedule
      return Response.json({ ok: true, regId: out.regId, status: out.status, replay: out.replay, locator: { orgId: parsed.orgId, pub: res.pub } }, { headers: nostore });
    }

    // Independent recovery (F1): locate an already-committed registration using ONLY the client-held
    // management secret (Authorization header) + the opaque locator — no signup link, no regId. Never
    // creates; after purge the record is gone and cannot be recreated. Also serves self-management view.
    if ((path === "/api/reg/recover" || path === "/api/reg/manage") && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      if ((await rateLimited(env, [{ key: "regmanage:ip:" + clientIp(request), windowMs: 900000, max: 120 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const orgId = String(b?.orgId || ""), pub = String(b?.pub || "");
      const mgmtSecret = bearer || String(b?.mgmtSecret || ""); // Authorization: Bearer preferred (F1)
      if (!orgId || orgId.length > 64 || !pub || pub.length > 80 || !mgmtSecret || mgmtSecret.length > 200) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nostore });
      const pr: any = await (await orgStub(orgId).fetch("https://do/reg-pub-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pub }) })).json();
      if (!pr.ok) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(pr.code));
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      if (!grOwns(pc, orgId, String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      if (path === "/api/reg/recover" || b?.action === "recover") {
        const rr = await grStub.fetch("https://do/reg/recover", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mgmtSecret }) });
        return Response.json(await rr.json(), { status: rr.status, headers: nostore });
      }
      const regId = String(b?.regId || "");
      if (!regId || regId.length > 80) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nostore });
      const sub = b?.action === "cancel" ? "https://do/reg/manage-cancel" : "https://do/reg/manage-view";
      const rr = await grStub.fetch(sub, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ regId, mgmtSecret }) });
      return Response.json(await rr.json(), { status: rr.status, headers: nostore });
    }

    // Public scoring-claim redemption (A.2d). A golfer presents their printed claim card — the opaque
    // {orgId, pub} locator (never the scoring code) + their golferId + the claim secret — and receives
    // their scoring/GPS session credential (sk) for their assigned pid. ATOMIC/RECOVERABLE: GolfRound's
    // redeem is recovery-safe and the sk is mint-once, so a lost response is safe to retry and never
    // strands the golfer or issues a second slot. Check-in is NOT required and grants nothing here.
    if (path === "/api/reg/claim" && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      if ((await rateLimited(env, [{ key: "regclaim:ip:" + clientIp(request), windowMs: 900000, max: 240 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const orgId = String(b?.orgId || ""), pub = String(b?.pub || "");
      const golferId = String(b?.golferId || ""), secret = bearer || String(b?.secret || "");
      const recovery = String(b?.recovery || ""); // device-generated single-use recovery secret (F1)
      if (!orgId || orgId.length > 64 || !pub || pub.length > 80 || !golferId || golferId.length > 80 || !secret || secret.length > 200) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nostore });
      if (!recovery || recovery.length < 16 || recovery.length > 200) return Response.json({ ok: false, reason: "no_recovery" }, { status: 400, headers: nostore });
      const pr: any = await (await orgStub(orgId).fetch("https://do/reg-pub-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pub }) })).json();
      if (!pr.ok) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      if (!publicEnvAllowed(String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      if ((await rateLimited(env, [{ key: "regclaim:code:" + pr.code, windowMs: 900000, max: 1200 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(pr.code));
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      if (!grOwns(pc, orgId, String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      const rr = await grStub.fetch("https://do/reg/claim-redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ golferId, secret, recovery }) });
      const out: any = await rr.json();
      // On success, hand the client the round code so it can launch scoring (#/r/<code>). The code is not a
      // scoring credential — scoring is gated by the minted sk + roster membership + verified identity — so
      // returning it only to a golfer who has just proven a valid claim is safe.
      if (out && out.ok) {
        out.code = pr.code;
        // A.3 Phase A — Contract C: this secure pass IS the slot's personal invitation, so redeeming it
        // proves ownership. If the redeemer is signed in, link their account to the slot (claimed, proof =
        // invite). Ownership and the scoring credential are stored and revoked independently. Linking is
        // best-effort: a failure (e.g. the account already owns another slot) never blocks scoring.
        const acct = await accountAuth(env, request);
        if (acct) {
          const lr: any = await (await grStub.fetch("https://do/reg/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "confirm-invite", golferId, accountId: acct.id, inviteOk: true }) })).json();
          out.linked = !!lr.ok; if (lr.ok) await noteEvent(acct, { key: "o:" + pub, kind: "outing", orgId, pub }); // P14-C
          if (!lr.ok) out.linkError = lr.error;
        } else if (recovery) {
          // A.3 Phase A — Contract D: an anonymous redeemer becomes a recoverable GUEST. The device recovery
          // secret doubles as the guest-ownership proof, stored hashed. Best-effort; never blocks scoring.
          try { const gr: any = await (await grStub.fetch("https://do/reg/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "guest", golferId, guestToken: recovery }) })).json(); out.guest = !!gr.ok; } catch { /* non-fatal */ }
        }
      }
      return Response.json(out, { status: rr.status, headers: nostore });
    }

    // D4 — account-based scoring recovery. A SIGNED-IN golfer who already OWNS a claimed slot re-homes their
    // scoring credential to this device (lost/replaced phone), without staff. Account headers are REQUIRED
    // (ownership is the proof). Same public gating as claim/check-in: pub-resolved, env-gated, rate-limited.
    // The DO enforces the contract — ownership alone never mints scoring; this only re-homes an existing
    // credential, and returns scoring:false for a claimed-but-never-scored slot.
    if (path === "/api/reg/resume" && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      if ((await rateLimited(env, [{ key: "regresume:ip:" + clientIp(request), windowMs: 900000, max: 120 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const orgId = String(b?.orgId || ""), pub = String(b?.pub || ""), golferId = String(b?.golferId || ""), recovery = String(b?.recovery || "");
      if (!orgId || orgId.length > 64 || !pub || pub.length > 80 || !golferId || golferId.length > 80) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nostore });
      const acct = await accountAuth(env, request);
      if (!acct) return Response.json({ ok: false, error: "sign-in-required" }, { status: 401, headers: nostore });
      const pr: any = await (await orgStub(orgId).fetch("https://do/reg-pub-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pub }) })).json();
      if (!pr.ok || !publicEnvAllowed(String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      if ((await rateLimited(env, [{ key: "regresume:code:" + pr.code, windowMs: 900000, max: 600 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(pr.code));
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      if (!grOwns(pc, orgId, String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      const rr = await grStub.fetch("https://do/reg/account-resume", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ golferId, accountId: acct.id, recovery }) });
      const out: any = await rr.json();
      if (out && out.ok && out.scoring) out.code = pr.code; // the round code, handed back only on a proven re-home
      return Response.json(out, { status: rr.status, headers: nostore });
    }

    // D-entry — unified Join flow, step 1: a golfer enters the outing CODE at greensidestrokes.com. Resolve
    // whether that code is a managed outing and, if so, hand back the opaque {orgId, pub} locator so the
    // client runs the SAME account-aware identify step as the group QR. A plain (non-managed) round returns
    // managed:false and the client just opens it. PII-free; the scoring code still grants nothing.
    {
      const jm = path.match(/^\/api\/outing\/([A-Za-z0-9]{3,12})\/join-info$/);
      if (jm && request.method === "GET") {
        if ((await rateLimited(env, [{ key: "joininfo:ip:" + clientIp(request), windowMs: 900000, max: 300 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
        const code = jm[1].toUpperCase();
        const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
        const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json().catch(() => ({}));
        if (!pc || !pc.outing || !pc.orgId) return Response.json({ ok: true, managed: false }, { headers: nostore });
        if (!publicEnvAllowed(String(pc.env))) return Response.json({ ok: true, managed: false }, { headers: nostore });
        const cr: any = await (await orgStub(String(pc.orgId)).fetch("https://do/reg-code-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) })).json().catch(() => ({}));
        if (!cr.ok || !cr.pub) return Response.json({ ok: true, managed: false }, { headers: nostore });
        return Response.json({ ok: true, managed: true, orgId: pc.orgId, pub: cr.pub, outingName: pc.outingName || null, courseName: pc.courseName || null, walkupMode: pc.walkupMode || "staff" }, { headers: nostore });
      }
    }

    // D-entry — unified Join flow, step 2: candidate identification. The golfer searches for their own name
    // across the field; matches carry their group so the client routes them to that group's account-aware
    // check-in. Account-aware (mine/taken) when signed in. Same public gating as check-in.
    if (path === "/api/reg/find" && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      if ((await rateLimited(env, [{ key: "regfind:ip:" + clientIp(request), windowMs: 900000, max: 300 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const orgId = String(b?.orgId || ""), pub = String(b?.pub || ""), name = String(b?.name || "");
      if (!orgId || orgId.length > 64 || !pub || pub.length > 80 || name.length > 80) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nostore });
      const pr: any = await (await orgStub(orgId).fetch("https://do/reg-pub-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pub }) })).json();
      if (!pr.ok || !publicEnvAllowed(String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      if ((await rateLimited(env, [{ key: "regfind:code:" + pr.code, windowMs: 900000, max: 1500 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(pr.code));
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      if (!grOwns(pc, orgId, String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      const viewer = await accountAuth(env, request);
      const rr = await grStub.fetch("https://do/reg/find-candidate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, viewerAccountId: viewer ? viewer.id : "" }) });
      return Response.json(await rr.json(), { status: rr.status, headers: nostore });
    }

    // D5 — public walk-up self-add from the Join flow (when no candidate slot fit). The DO enforces the
    // staff-configured policy: staff-only is refused, pending queues a request, open self-registers (both
    // enforce capacity/waitlist/duplicate). Same public gating as check-in. Account optional.
    if (path === "/api/reg/walkup" && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      if ((await rateLimited(env, [{ key: "walkup:ip:" + clientIp(request), windowMs: 900000, max: 60 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const orgId = String(b?.orgId || ""), pub = String(b?.pub || ""), name = String(b?.name || "");
      if (!orgId || orgId.length > 64 || !pub || pub.length > 80 || name.trim().length < 2 || name.length > 60) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nostore });
      const pr: any = await (await orgStub(orgId).fetch("https://do/reg-pub-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pub }) })).json();
      if (!pr.ok || !publicEnvAllowed(String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      if ((await rateLimited(env, [{ key: "walkup:code:" + pr.code, windowMs: 900000, max: 300 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(pr.code));
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      if (!grOwns(pc, orgId, String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      const viewer = await accountAuth(env, request);
      const rr = await grStub.fetch("https://do/reg/walkup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, accountId: viewer ? viewer.id : "", confirm: b?.confirm === true, opId: String(b?.opId || "").slice(0, 80) }) });
      return Response.json(await rr.json(), { status: rr.status, headers: nostore });
    }

    // A.3 Phase 2 — PUBLIC group check-in. A golfer scans the group's QR and self-checks-in (and can check
    // in the rest of their foursome). Opaque {orgId, pub} + group number — never the scoring code, never a
    // secret, never a scoring credential. Same public gating as claim/signup: pub-resolved, env-gated (pilot
    // exposes test-env outings only), and rate-limited per IP + per code. The GolfRound seg authorizes by
    // group MEMBERSHIP and only flips the check-in flag.
    if (path === "/api/reg/group-checkin" && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      if ((await rateLimited(env, [{ key: "gci:ip:" + clientIp(request), windowMs: 900000, max: 300 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const orgId = String(b?.orgId || ""), pub = String(b?.pub || "");
      if (!orgId || orgId.length > 64 || !pub || pub.length > 80) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nostore });
      const pr: any = await (await orgStub(orgId).fetch("https://do/reg-pub-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pub }) })).json();
      if (!pr.ok) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      if (!publicEnvAllowed(String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      if ((await rateLimited(env, [{ key: "gci:code:" + pr.code, windowMs: 900000, max: 1500 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(pr.code));
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      if (!grOwns(pc, orgId, String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      // A.3 Phase A — Contract E: group check-in is presence only. "checkin" toggles the flag; anything else
      // (including a legacy "enter") is treated as a view / refused downstream. The scoring code is NEVER
      // handed back here — scoring now requires a separate secure claim, not check-in.
      const action = b.action === "checkin" ? "checkin" : (b.action === "enter" ? "enter" : "view");
      // Optional account recognition: if the viewer is signed in, their verified accountId is passed so the
      // view can mark "mine" (their own slot). No account is required to check in.
      const viewer = await accountAuth(env, request);
      const rr = await grStub.fetch("https://do/reg/group-checkin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ group: b.group, action, golferId: b.golferId, checkedIn: b.checkedIn === true, viewerAccountId: viewer ? viewer.id : "" }) });
      return Response.json(await rr.json(), { status: rr.status, headers: nostore });
    }

    // A.3 Phase A — account candidate selection / claim. A SIGNED-IN account (verified via account headers)
    // selects its candidate slot in an outing it reached by pub. Candidate identification ONLY — no
    // ownership and no scoring credential are granted here. Same public gating as check-in: pub-resolved,
    // env-gated (pilot = test-env only), and rate-limited per account. Invitation proof is verified
    // separately (not yet wired), so "confirm-invite" cannot succeed from this route alone.
    if (path === "/api/reg/link" && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      const acct = await accountAuth(env, request);
      if (!acct) return Response.json({ ok: false, error: "sign-in-required" }, { status: 401, headers: nostore });
      if ((await rateLimited(env, [{ key: "claim:acct:" + acct.id, windowMs: 900000, max: 120 }], { required: true })).limited) return Response.json({ ok: false, error: "rate-limited" }, { status: 429, headers: nostore });
      const b = await request.json<any>().catch(() => ({}));
      const orgId = String(b?.orgId || ""), pub = String(b?.pub || "");
      if (!orgId || orgId.length > 64 || !pub || pub.length > 80) return Response.json({ ok: false, error: "bad-request" }, { status: 400, headers: nostore });
      const pr: any = await (await orgStub(orgId).fetch("https://do/reg-pub-resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pub }) })).json();
      if (!pr.ok || !publicEnvAllowed(String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(pr.code));
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      if (!grOwns(pc, orgId, String(pr.env))) return Response.json({ ok: false, error: "not-found" }, { status: 404, headers: nostore });
      // accountId is the Worker-verified account; the DO trusts it (internal call only). inviteOk stays false
      // until a verified personal invitation is wired (next increment), so only candidate "select" succeeds.
      // "select" marks a candidate; "attach" converts a proven guest to a claimed account (guestToken is the
      // guest's recovery proof). Finalizing via a personal invitation flows only from the pass-redeem route.
      if (b.action !== "select" && b.action !== "attach" && b.action !== "cancel") return Response.json({ ok: false, error: "bad-action" }, { status: 400, headers: nostore });
      const rr = await grStub.fetch("https://do/reg/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: b.action, golferId: b.golferId, accountId: acct.id, inviteOk: false, guestToken: b.guestToken }) });
      return Response.json(await rr.json(), { status: rr.status, headers: nostore });
    }

    // Staff registration control (manageEvents): configure, enable + (re)mint the signup link, or
    // disable. Enable/rotate/disable span GolfRound + Organization storage; generation-aware and
    // failure-reporting (never reports success when a required write fails; F3). Ownership is
    // revalidated at the GolfRound mutation boundary (the `orgId` is passed and verified there).
    const oreg = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/outing\/([A-Za-z0-9]+)\/registration$/);
    if (oreg) {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = oreg[1], code = oreg[2].toUpperCase();
      const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
      if (!meta.ok || !meta.role) return Response.json({ ok: false, error: "not-a-member" }, { status: 403 });
      const rr = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)).fetch("https://do/");
      if (!rr.ok) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      const st: any = await rr.json();
      if (String(st.orgId || "") !== orgId || String(st.env || "prod") !== meta.env || !st.outing) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));

      if (request.method === "GET") {
        if (!can(meta.role, "view")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
        return Response.json({ ok: true, config: pc, canManage: can(meta.role, "manageEvents") }, { headers: nostore });
      }
      if (!can(meta.role, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const b = await request.json<any>().catch(() => ({}));
      // actor context carried to GolfRound, which independently revalidates the live role (F1). Trusted
      // fields are forced LAST so a client body can never override actorId/orgId/code (R2-F1). `extra` here
      // is always server-constructed, but we keep the non-overridable ordering for defence in depth.
      const staffBody = (extra: Record<string, unknown>) => JSON.stringify({ ...extra, orgId, code, actorId: a.id });

      if (b.disable) {
        const ds: any = await (await grStub.fetch("https://do/reg/disable", { method: "POST", headers: { "content-type": "application/json" }, body: staffBody({}) })).json();
        if (!ds || ds.ok === false || ds.error) return Response.json({ ok: false, error: ds?.error || "disable-failed" }, { status: 403, headers: nostore });
        const lc: any = await (await orgFwd(orgId, "/reg-link-clear", a.id, { code, nonce: ds.nonce })).json();
        if (!lc.ok) return Response.json({ ok: false, error: "link-clear-failed", disabled: true }, { status: 500, headers: nostore });
        const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
        return Response.json({ ok: true, config: pc, regLinkId: null }, { headers: nostore });
      }
      if (b.patch && typeof b.patch === "object") {
        const cr: any = await (await grStub.fetch("https://do/reg/config-set", { method: "POST", headers: { "content-type": "application/json" }, body: staffBody({ patch: b.patch }) })).json();
        if (!cr.ok) return Response.json({ ok: false, error: "config", detail: cr.error }, { status: cr.error === "forbidden" || cr.error === "ownership" || cr.error === "not-a-member" ? 403 : 400, headers: nostore });
      }
      let regLinkId: string | null = null;
      // F6 — redisplay the EXISTING link without rotating (organizers may have already distributed it).
      if (b.show) {
        const sl: any = await (await grStub.fetch("https://do/reg/show-link", { method: "POST", headers: { "content-type": "application/json" }, body: staffBody({}) })).json();
        if (sl.ok && sl.secret) regLinkId = mintRegLinkId(orgId, sl.secret);
        const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
        return Response.json({ ok: true, config: pc, regLinkId, enabled: sl.enabled, recoverable: sl.ok ? true : (sl.recoverable !== false) }, { headers: nostore });
      }
      if (b.rotate) {
        if (contained()) return Response.json({ ok: false, error: "registration-contained" }, { status: 503, headers: nostore }); // A.2f-F3 — no NEW registration opening under containment
        // Pilot cannot open anonymous PRODUCTION registration (F2 of A.2b review).
        if (meta.env !== "test" && env.COURSE_MGMT !== "ga") return Response.json({ ok: false, error: "prod-registration-not-open" }, { status: 403, headers: nostore });
        const rot: any = await (await grStub.fetch("https://do/reg/rotate", { method: "POST", headers: { "content-type": "application/json" }, body: staffBody({}) })).json();
        if (rot.error || !rot.secret) return Response.json({ ok: false, error: rot.error || "rotate-failed" }, { status: rot.error && rot.error !== "org-unreachable" ? 403 : 500, headers: nostore });
        const secretHash = await sha256Hex(rot.secret);
        const ls: any = await (await orgFwd(orgId, "/reg-link-set", a.id, { code, secretHash, nonce: rot.nonce })).json();
        if (!ls.ok) return Response.json({ ok: false, error: ls.error === "stale" ? "stale-rotation" : "link-failed" }, { status: ls.error === "stale" ? 409 : 500, headers: nostore });
        regLinkId = mintRegLinkId(orgId, rot.secret);
      }
      const pc: any = await (await grStub.fetch("https://do/reg/public-config")).json();
      return Response.json({ ok: true, config: pc, regLinkId }, { headers: nostore });
    }

    // ===== A.2c — staff registration roster + management =====
    // Shared authorization for every staff registration route: account auth, live org membership, and
    // authoritative orgId/env/outing ownership on the GolfRound object. The GolfRound /reg/staff-*
    // routes independently re-verify ownership (the orgId is passed and checked at that boundary).
    const oregsBase = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/outing\/([A-Za-z0-9]+)\/registrations(\/(export|import))?$/);
    if (oregsBase) {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = oregsBase[1], code = oregsBase[2].toUpperCase(), suffix = oregsBase[4];
      const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
      if (!meta.ok || !meta.role) return Response.json({ ok: false, error: "not-a-member" }, { status: 403 });
      if (!can(meta.role, "view")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
      const st: any = await (await grStub.fetch("https://do/")).json().catch(() => null);
      if (!st || String(st.orgId || "") !== orgId || String(st.env || "prod") !== meta.env || !st.outing) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const canContact = can(meta.role, "viewContact");       // PII + export
      const canManage = can(meta.role, "manageEvents");        // config/corrections/promote/cancel/delete/import/purge
      const canBoard = can(meta.role, "checkIn");              // check-in

      // Trusted context forced LAST (R2-F1) — a client body can never override actorId/orgId/code.
      const sbody = (extra: Record<string, unknown>) => JSON.stringify({ ...extra, orgId, code, actorId: a.id });
      // Export (CSV). Contact columns only with viewContact. Requires manage (a bulk data extract).
      if (suffix === "export" && request.method === "POST") {
        if (!canManage) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        const r = await grStub.fetch("https://do/reg/staff-export", { method: "POST", headers: { "content-type": "application/json" }, body: sbody({ includeContact: canContact }) });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="registrations-${code}.csv"`, "cache-control": "no-store" } });
      }
      // Import preview / commit (manageEvents). Bounded size + strict shape.
      if (suffix === "import" && request.method === "POST") {
        if (!canManage) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        const b = await request.json<any>().catch(() => ({}));
        if (!Array.isArray(b.rows) || b.rows.length > 500) return Response.json({ ok: false, error: "bad-rows" }, { status: 400 });
        for (const row of b.rows) { if (!row || typeof row !== "object" || (row.name != null && (typeof row.name !== "string" || row.name.length > 60)) || (row.email != null && (typeof row.email !== "string" || row.email.length > 120)) || (row.phone != null && (typeof row.phone !== "string" || row.phone.length > 24)) || (row.teamName != null && (typeof row.teamName !== "string" || row.teamName.length > 80))) return Response.json({ ok: false, error: "bad-row-field" }, { status: 400 }); }
        const r = await grStub.fetch("https://do/reg/staff-import", { method: "POST", headers: { "content-type": "application/json" }, body: sbody({ rows: b.rows, commit: !!b.commit, importId: String(b.importId || "").slice(0, 80), includeGroups: Array.isArray(b.includeGroups) ? b.includeGroups.slice(0, 500) : undefined }) });
        return Response.json(await r.json(), { status: r.status, headers: nostore });
      }
      // List roster (GET). PII only for viewContact; audit only for manageEvents.
      if (!suffix && request.method === "GET") {
        const u = new URL(request.url);
        const body = { orgId, code, actorId: a.id, search: (u.searchParams.get("q") || "").slice(0, 80), status: u.searchParams.get("status") || undefined, limit: Math.min(200, Number(u.searchParams.get("limit")) || 50), offset: Math.max(0, Number(u.searchParams.get("offset")) || 0), includeContact: canContact, includeAudit: canManage };
        const r: any = await (await grStub.fetch("https://do/reg/staff-list", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
        if (!r.ok) return Response.json({ ok: false, error: r.error || "forbidden" }, { status: 403, headers: nostore });
        return Response.json({ ...r, canManage, canContact, canBoard, role: meta.role }, { headers: nostore });
      }
      // Mutations (POST). Check-in needs checkIn; everything else manageEvents. GolfRound re-checks live.
      if (!suffix && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const act = String(b.action || "");
        if (act === "checkin" ? !canBoard : !canManage) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        // R2-F1 — forward only allowlisted mutation fields; trusted context is forced server-side.
        const r = await grStub.fetch("https://do/reg/staff-mutate", { method: "POST", headers: { "content-type": "application/json" }, body: staffForward(b, REG_MUTATE_FIELDS, { orgId, code, actorId: a.id }) });
        return Response.json(await r.json(), { status: r.status, headers: nostore });
      }
      return Response.json({ ok: false, error: "bad-request" }, { status: 400 });
    }

    // A.2d — staff SCORING integration: assign registered golfers to scoring slots + playing groups, bulk
    // auto-fill groups, print claim cards, and read the assignment snapshot. Ownership + live role are
    // re-verified at the GolfRound boundary (orgId/actorId passed). GET = view; assign/unassign/autofill =
    // manageEvents; claim-cards = manageEvents (exposes the private claim secrets).
    const oscore = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/outing\/([A-Za-z0-9]+)\/scoring(\/(assign|unassign|autofill-groups|claim-cards|reissue|set-hcp|set-group-size|set-group-name|set-group-start|shotgun-assign|set-collect-hcp|set-team-mode|place|remove-member|issue-passes|revoke-pass|claim-slot|reopen-slot|set-walkup-mode|walkups|walkup-approve|walkup-decline))?$/);
    if (oscore) {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = oscore[1], code = oscore[2].toUpperCase(), op = oscore[4];
      const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
      if (!meta.ok || !meta.role) return Response.json({ ok: false, error: "not-a-member" }, { status: 403 });
      if (!can(meta.role, "view")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const grStub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
      const st: any = await (await grStub.fetch("https://do/")).json().catch(() => null);
      if (!st || String(st.orgId || "") !== orgId || String(st.env || "prod") !== meta.env || !st.outing) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const canManage = can(meta.role, "manageEvents");
      const trusted = { orgId, code, actorId: a.id }; // authoritative context (R2-F1)
      // Assignment snapshot (view).
      if (!op && request.method === "GET") {
        const r = await grStub.fetch("https://do/reg/assignments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(trusted) });
        const base: any = await r.json();
        // A.3 Phase 2 — attach the opaque `pub` locator (never the scoring code) so the staff UI can build
        // each group's public check-in QR. Null until signup/registration has been opened for the outing.
        let pub: string | null = null;
        try { const gv: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json(); pub = (gv.events || []).find((e: any) => e.code === code && e.type === "outing")?.pub || null; } catch { pub = null; }
        return Response.json({ ...base, pub, canManage, role: meta.role }, { status: r.status, headers: nostore });
      }
      if (op && request.method === "POST") {
        if (!canManage) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        const b = await request.json<any>().catch(() => ({}));
        // R2-F1 — forward only allowlisted scoring fields; actorId/orgId/code forced server-side.
        const r = await grStub.fetch(`https://do/reg/${op}`, { method: "POST", headers: { "content-type": "application/json" }, body: staffForward(b, SCORING_FIELDS, trusted) });
        const out: any = await r.json();
        // Claim cards need the opaque `pub` locator (never the scoring code) to build each golfer's claim
        // link. Look it up from the org's event index for this member; the per-golfer secret already comes
        // from GolfRound. If the event has no pub yet (signup never opened), the client prompts to open it.
        if (op === "claim-cards" && out && out.ok) {
          try {
            const gv: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
            out.pub = (gv.events || []).find((e: any) => e.code === code && e.type === "outing")?.pub || null;
          } catch { out.pub = null; }
        }
        return Response.json(out, { status: r.status, headers: nostore });
      }
      return Response.json({ ok: false, error: "bad-request" }, { status: 400 });
    }

    // F2 — RECOVERABLE sandbox reset. Phase 1: for each outing, atomically disable+purge (reset-outing)
    // and clear its signup-link routing — collecting results, NEVER best-effort. The authoritative event
    // index is cleared ONLY after every purge + link-clear is CONFIRMED. On any failure we stop and
    // report a partial result WITHOUT clearing the index, so the operation is safe to retry (reset-outing
    // is idempotent). Disabling first prevents a concurrent signup from recreating data mid-reset. Test
    // org only; scoring history and production isolation are untouched (reset-outing refuses non-test).
    if (path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/reset$/) && request.method === "POST") {
      if (!regEnabled()) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = path.split("/")[3];
      const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
      if (!view.ok || !can(view.role, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      if (String(view.org?.env) !== "test") return Response.json({ ok: false, error: "reset-only-on-test-org" }, { status: 403 });
      // A.2f-F1 — BEGIN: raise the org reset lock (blocks concurrent event creation from escaping) and take
      // the authoritative event list. Then RETIRE each outing at its DO boundary, RE-SCANNING for any event
      // that slipped in before the lock engaged (bounded). Event references are removed ONLY after every
      // outing is fully contained. Unsupported (non-outing) event types are reported, never silently orphaned.
      const begin: any = await (await orgFwd(orgId, "/reset-begin", a.id, {})).json();
      if (!begin.ok) return Response.json({ ok: false, error: begin.error || "reset-begin-failed" }, { status: 403, headers: nostore });
      const failures: any[] = [];
      const unsupported: any[] = [];
      const retired = new Set<string>();
      let events: any[] = Array.isArray(begin.events) ? begin.events : [];
      const dropped: any[] = [];
      for (let pass = 0; pass < 3; pass++) {
        for (const e of events) {
          if (retired.has(String(e.code)) || dropped.some((d) => d.code === e.code)) continue;
          // P13 (workstream D) — the test club's own TEST leagues and Ryder Cups are removed too. Each object checks for
          // itself that it is a test-environment competition owned by the test club ("not-sandbox" otherwise: such a
          // reference is dropped from the index and the object is left exactly as it was).
          if (e.type === "league" || e.type === "cup") {
            try {
              const ns: any = e.type === "league" ? env.LEAGUE : env.CUP_EVENT;
              const pr = await ns.get(ns.idFromName(String(e.code).toUpperCase())).fetch("https://do/__sbx-purge", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
              const pj: any = await pr.json().catch(() => null);
              if (pr.status === 404 || (pj && pj.ok)) retired.add(String(e.code));
              else if (pr.status === 403) dropped.push({ code: e.code, reason: "foreign-or-stale-ref" });
              else failures.push({ code: e.code, error: "retire-failed" });
            } catch { failures.push({ code: e.code, error: "unreachable" }); }
            continue;
          }
          if (e.type !== "outing" && e.type !== "tournament") { if (!unsupported.some((u) => u.code === e.code)) unsupported.push({ code: e.code, type: e.type }); continue; }
          const gr = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(e.code)));
          try {
            // OWNERSHIP PRE-CHECK: only retire a round that is genuinely THIS org's test outing. A stale or
            // malformed index reference that points elsewhere (a foreign round, a prod-env round, or a code
            // with no round) is NEVER touched — it is simply dropped from the index. This keeps production
            // events + personal histories untouched while still letting the sandbox index be cleared.
            const stRes = await gr.fetch("https://do/");
            const st: any = stRes.ok ? await stRes.json().catch(() => null) : null;
            if (!st || String(st.orgId || "") !== orgId || String(st.env || "prod") !== "test" || !st.outing) {
              dropped.push({ code: e.code, reason: "foreign-or-stale-ref" });
              await (await orgFwd(orgId, "/reg-link-clear", a.id, { code: e.code })).json().catch(() => ({}));
              continue;
            }
            const pr: any = await (await gr.fetch("https://do/reg/reset-outing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId, code: e.code, actorId: a.id }) })).json();
            if (!pr.ok) { failures.push({ code: e.code, error: pr.error || "retire-failed", remaining: pr.remaining, skLeft: pr.skLeft, posLeft: pr.posLeft }); continue; }
            await (await orgFwd(orgId, "/reg-link-clear", a.id, { code: e.code })).json().catch(() => ({}));
            retired.add(String(e.code));
          } catch { failures.push({ code: e.code, error: "unreachable" }); }
        }
        // re-scan while the lock is held: catch an event-add that raced in before the lock engaged
        const re: any = await (await orgFwd(orgId, "/reset-begin", a.id, {})).json();
        events = Array.isArray(re.events) ? re.events : [];
        const remainingOutings = events.filter((e) => (e.type === "outing" || e.type === "tournament" || e.type === "league" || e.type === "cup") && !retired.has(String(e.code)) && !dropped.some((d) => d.code === e.code) && !failures.some((f) => f.code === e.code));
        if (!remainingOutings.length) break;
      }
      if (failures.length || unsupported.length) {
        // Containment incomplete → DO NOT clear the index (no orphaning). Lower the lock so the test org is
        // not wedged; the retired outings are already contained at their DO boundary. Safe to retry.
        await (await orgFwd(orgId, "/reset-abort", a.id, {})).json().catch(() => ({}));
        return Response.json({ ok: false, error: "partial", retired: [...retired], dropped, failures, unsupported, note: "event index NOT cleared (retired outings remain contained at their DO boundary); safe to retry" }, { status: 409, headers: nostore });
      }
      // P13 (workstream D) — the test course's own activity feed (test rounds started on it) is cleared with the test
      // club's reset. Rounds already saved in a tester's account stay theirs to delete (Test activity, "Your test rounds").
      let testRounds = 0;
      if (orgId === SANDBOX_ORG_ID) { try { const cr: any = await (await catalog(env).fetch("https://do/sandboxcourse", { method: "POST", body: JSON.stringify({ clearActivity: true }) })).json(); testRounds = Number(cr?.cleared) || 0; } catch { /* reported as 0 */ } }
      const rr: any = await (await orgFwd(orgId, "/reset", a.id, { retired: [...retired], dropped, testRounds })).json(); // fully contained → clear index + lower lock; audited (who, when, what)
      return Response.json({ ok: !!rr.ok, retired: [...retired], dropped, purged: retired.size, testRounds, audit: rr.audit || null }, { headers: nostore });
    }

    // P13 (workstream D) — start / stop simulated course activity. The GS2 Test Golf Club only; the club's own object
    // checks the caller's live role and that it IS the test club, and writes the audit entry.
    { const sm = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/sim$/);
      if (sm && request.method === "POST") {
        if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
        const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
        if (sm[1] !== SANDBOX_ORG_ID) return Response.json({ ok: false, error: "test-club-only" }, { status: 403, headers: { "cache-control": "no-store" } });
        const b = await request.json<any>().catch(() => ({}));
        const r = await orgFwd(sm[1], "/sim", a.id, { action: b?.action, groups: b?.groups, speed: b?.speed });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      } }

    if (path === "/api/org/create" && request.method === "POST") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      // In limited pilot, ordinary customers cannot create production organizations — only the
      // owner-provisioned test club (and whoever is invited to it) operates. General availability
      // opens creation.
      if (env.COURSE_MGMT !== "ga") return Response.json({ ok: false, error: "Course management is in limited pilot — creating new organizations isn't open yet." }, { status: 403 });
      if (!(await entitled(env, "acct:" + a.id, "course.management")).granted) return notEntitled("course.management"); // P12 final (H)
      const b = await request.json<any>().catch(() => ({}));
      const orgId = "o_" + genCode(12);
      const r: any = await (await orgStub(orgId).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId, name: String(b.name || "Organization").slice(0, 80), ownerAccountId: a.id, env: "prod", plan: "free" }) })).json();
      if (!r.ok) return Response.json({ ok: false, error: "create failed" });
      await a.stub.fetch("https://do/orgs", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ add: { orgId, name: String(b.name || "Organization").slice(0, 80), role: "owner" } }) });
      return Response.json({ ok: true, orgId, role: "owner" });
    }

    // Owner-facing test-club provisioning — account-authenticated, no ADMIN_KEY in any URL. Only an
    // account on the PLATFORM_OWNERS allowlist may ensure the permanent "GSS Test Golf Club" (env=test),
    // owned by themselves. Idempotent and owner-preserving: re-running never replaces the existing owner
    // (Organization /init is create-once). This opens the sandbox WITHOUT opening the commercial platform.
    if (path === "/api/org/test-club" && request.method === "POST") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const owners = String(env.PLATFORM_OWNERS || "").split(",").map((s) => s.trim()).filter(Boolean);
      if (!owners.includes(a.id)) return Response.json({ ok: false, error: "Only a platform owner can set up the test club." }, { status: 403 });
      const orgId = "gss-test-club";
      const r: any = await (await orgStub(orgId).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId, name: SANDBOX_NAME, ownerAccountId: a.id, env: normEnv("test"), plan: "free" }) })).json();
      if (r.ok && !r.already) await a.stub.fetch("https://do/orgs", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ add: { orgId, name: SANDBOX_NAME, role: "owner" } }) });
      // P12 §4 — the club comes with its synthetic 18-hole course (created once; never in public search).
      let course: any = null;
      try { course = ((await (await catalog(env).fetch("https://do/sandboxcourse", { method: "POST", body: JSON.stringify({ ensure: true, by: a.id }) })).json()) as any).course || null; } catch { /* the club still opens; the course is created on the first eligible search */ }
      return Response.json({ ok: true, orgId, created: !r.already, name: SANDBOX_NAME, course });
    }
    // P12R §3 — the sandbox dashboard's activity: the test rounds played on the test course, read from each round's own
    // object. Platform owner or test-club staff only (the same server check as search). Real rounds are never listed.
    if (path === "/api/org/test-club/activity" && request.method === "GET") {
      if (!(await sandboxEligible(env, request))) return Response.json({ ok: false, error: "sandbox-auth" }, { status: 403 });
      const list: any[] = ((await (await catalog(env).fetch("https://do/sandboxcourse", { method: "POST", body: JSON.stringify({ activity: true }) })).json().catch(() => ({}))) as any).rounds || [];
      const out = await Promise.all(list.slice(0, 15).map(async (x) => {
        try {
          const st: any = await (await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(x.code).toUpperCase())).fetch("https://do/", { headers: { "x-sbx-internal": "1" } })).json(); // P12R3: an audited internal read
          if (!st || st.env !== "test" || !Array.isArray(st.players)) return null;
          const players = (st.players || []).map((p: any) => { const sc = (st.scores && st.scores[p.id]) || {}; const vals = Object.values(sc).map((v: any) => Number(v && typeof v === "object" ? v.s ?? v.strokes : v)).filter((n) => Number.isFinite(n) && n > 0); return { name: String(p.name || "Golfer").slice(0, 40), thru: vals.length, total: vals.reduce((a2, b2) => a2 + b2, 0) }; });
          return { code: x.code, at: x.at, course: st.courseName || SANDBOX_NAME, tee: st.teeName || null, format: (st.formats && st.formats[0]) || st.format || "stroke", ended: !!st.endedAt, holes: Array.isArray(st.course) && st.course.length ? st.course.length : null, players };
        } catch { return null; }
      }));
      return Response.json({ ok: true, rounds: out.filter(Boolean) });
    }
    // P12 §4 — RESET the test course to its canonical synthetic card and hole map. Platform owner only, requires a
    // reason, audited in the map audit trail. It touches the test course ONLY (no rounds, no events, no real course).
    if (path === "/api/org/test-club/course-reset" && request.method === "POST") {
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const owners = String(env.PLATFORM_OWNERS || "").split(",").map((s) => s.trim()).filter(Boolean);
      if (!owners.includes(a.id)) return Response.json({ ok: false, error: "Only a platform owner can reset the test course." }, { status: 403 });
      const b = await request.json<any>().catch(() => ({})); const reason = String(b?.reason || "").trim();
      const r: any = await (await catalog(env).fetch("https://do/sandboxcourse", { method: "POST", body: JSON.stringify({ reset: true, by: a.id, reason }) })).json().catch(() => null);
      return Response.json(r && r.ok ? { ok: true, course: r.course, reset: true } : { ok: false, error: "reset-failed" }, { status: r && r.ok ? 200 : 500 });
    }

    // Create an outing OWNED by an organization. The Org DO reports the actor's live role + the org's
    // env; the Worker applies the pure manageEvents policy, creates the outing stamped with the org id
    // + env, then idempotently adds it to the org's event index. A test org only ever makes test
    // outings. (Minimum integration — not the full Phase 2 wizard.)
    const ocreate = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/outing$/);
    if (ocreate && request.method === "POST") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = ocreate[1];
      const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
      if (!meta.ok || !meta.role) return Response.json({ ok: false, error: "not-a-member" }, { status: 403 });
      if (!can(meta.role, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const cfg = await request.json<any>().catch(() => ({}));
      // The coordinator token is minted + stored but deliberately NOT returned for an org-owned outing:
      // staff never hold a static coordinator credential that could survive org revocation. Management
      // stays on the authoritative org-permission layer; GolfRound coordinator actions fail closed.
      { cfg.outing = true; cfg.env = meta.env; const gate = await competitionCourseGate(env, cfg); if (gate) return Response.json({ ok: false, ...gate }, { status: gate.status || 422 }); } // P11-4
      const { code } = await createRound(env, ctx, { ...cfg, outing: true, orgId, env: meta.env });
      // Idempotent index — re-adding the same code is a no-op, so a retry can't duplicate or orphan it.
      await orgStub(orgId).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": a.id, "content-type": "application/json" }, body: JSON.stringify({ type: "outing", code, name: cfg.name || cfg.courseName || "Outing" }) }).catch(() => {});
      return Response.json({ ok: true, code, env: meta.env });
    }

    // Org-scoped live board: ONLY this org's own events, never every private round at the geographic
    // course. Read-only; resource-level check that each round actually belongs to this org.
    const oboard = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/board$/);
    if (oboard && request.method === "GET") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = oboard[1];
      const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
      if (!view.ok) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const orgEnv = String(view.org?.env || "prod");
      const rounds0 = await loadOrgRounds(orgId, orgEnv, view.events || [], { positions: true, progress: true, links: view.paceLinks || [], since: Date.now() - TV_KEEP_MS, sim: view.sim });
      // F-D — server-side tracking numbers (stable while the group is active) for the staff "TV #".
      // P15: everything that has to be waited for comes first, then the consent re-check, then only arithmetic: a
      // withdrawal can no longer land between the re-check and the answer.
      const tv0 = await tvAssign(orgId, rounds0), amap = await aliasMap(orgId, view.paceLinks || [], view.events); // [INTEL-NAV] shared projections reach staff under an alias, never their code
      const { rounds, may, role } = await lastCheck(orgId, Number(view.paceWdEpoch) || 0, rounds0, request, { acct: a.id }); // consent and role: the last wait before the answer
      const no = notStaff(may); if (no) return no;
      const still = leftOut(rounds0, rounds), tv = still.keys(tv0 as Record<string, any>), runs = can(role, "runField");
      // [INTEL-NAV] the format-agnostic operational summary (de-duplicated counts, measured / reported / score-entry /
      // estimate evidence per group) computed server-side from the same field the TV uses.
      const settingsB = normPaceSettings(view.pace);
      // [P15-LIVE] the summary, the counts and the list of groups that are out come from one field: the groups out NOW
      // (lib/liveNow.ts). Finished, cancelled, later and abandoned events are not in it.
      const fieldB = computeLiveField(rounds, settingsB, Date.now(), view.rangerSeen || null);
      const intel = { ...intelSummary(rounds as IntelRound[], [...fieldB.groups, ...fieldB.waiting], fieldB.bottlenecks, tv, (rounds0 as any)._dedup || { objects: 0, groups: 0, merged: [] }),
        live: { keys: fieldB.groups.map((g) => g.key), waiting: fieldB.waiting.map((g) => g.key), quiet: fieldB.quiet } };
      // F3 — never cache or retain a GPS board response across org/account changes. Where golfers stand is for the people who run the field; the reading role sees the hole.
      return Response.json(scrubCodes({ ok: true, org: { orgId, name: view.org?.name, env: view.org?.env }, role, pace: view.pace || null, ranger: still.keys(view.ranger), seen: runs ? still.keys(view.rangerSeen) : Object.fromEntries(Object.entries<any>(still.keys(view.rangerSeen) || {}).map(([k, v]) => [k, { ...v, note: undefined }])), tv, tvDisplay: view.tvDisplay || { enabled: false }, paceOpen: !!view.paceOpen, paceLinks: still.links(view.paceLinks), rounds: runs ? clientRounds(rounds) : clientRounds(rounds).map((r: any) => ({ ...r, positions: {}, ...(r.state ? { state: { ...r.state, positions: {} } } : {}) })), intel }, amap), { headers: { "cache-control": "no-store" } });
    }

    // F-D — PUBLIC clubhouse TV board. Returns ONLY the minimal TvPayload (anonymous tracking number, hole,
    // thru, pace status, delay-hole notes) — built here at the server boundary, so no name, group id, round
    // code, coordinate, score or event name ever leaves the Worker on this route. Authorized by EITHER a
    // signed-in org member (staff preview) OR the org's display key (x-tv-key; only its hash is stored).
    // The anonymous clubhouse payload, built ONCE for the pace display (/tv) and the course display (/display): the same
    // rounds, consent re-check, tracking numbers and (P13, workstream D) the test club's simulated groups, which are
    // labelled on the display itself through its existing notes line. `info` comes from the display key or the member.
    const publicBoard = async (orgId: string, info: any) => {
      const rounds0 = await loadOrgRounds(orgId, String(info.env || "prod"), info.events || [], { positions: true, progress: true, links: info.links, since: Date.now() - TV_KEEP_MS, sim: info.sim });
      const tv0 = await tvAssign(orgId, rounds0);
      const { rounds, may } = await lastCheck(orgId, info.wdEpoch || 0, rounds0, request, { acct: info.acct, tv: info.tvHash }); // the last wait before the answer (P15)
      const no = notStaff(may); if (no) return { no };
      const tv = leftOut(rounds0, rounds).keys(tv0 as Record<string, any>);
      const settings = normPaceSettings(info.pace);
      const now = Date.now();
      const field = computeLiveField(rounds, settings, now, info.seen || null); // [P15-LIVE] the same groups staff see
      const pay: any = tvPayload([...field.groups, ...field.waiting], field.bottlenecks, tv, info.club || "", settings, now);
      if ((rounds as any[]).some((r) => r && r.simulated === true)) { pay.simulated = true; pay.notes = ["Simulated groups are shown for testing. They are not real golfers.", ...pay.notes]; }
      return { pay, field, tv, rounds };
    };
    const otv = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tv$/);
    if (otv && request.method === "GET") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const orgId = otv[1];
      const ipk = clientIp(request);
      const rl = await rateLimited(env, [{ key: "tv:ip:" + ipk, windowMs: 60000, max: 30 }]);
      if (rl.limited) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
      // F2 — the display key travels only in the x-tv-key header (the page keeps it in the URL fragment, which
      // browsers never send). It is never logged, echoed or put in a query string; only its SHA-256 is compared
      // (constant-time) by the Org DO. Wrong keys are additionally limited per IP (10 / 10 min) so a guessing
      // run is cut off long before the 30/min board budget.
      const key = request.headers.get("x-tv-key") || "";
      let info: any = null;
      if (key) {
        const badB = { key: "tvbad:ip:" + ipk, windowMs: 600000, max: 10 };
        if (await rateOver(env, badB)) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
        const r = key.length > 100 || !/^[A-Za-z0-9]+$/.test(key) ? null : await orgStub(orgId).fetch("https://do/tv-key-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: await sha256Hex("tv:" + key) }) });
        const d: any = r ? await r.json().catch(() => ({})) : {};
        if (!d.ok) { await rateLimited(env, [badB]).catch(() => null); return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); }
        info = { tvHash: await sha256Hex("tv:" + key), env: d.env, club: d.club, pace: d.pace, events: d.events, links: d.paceLinks || [], seen: d.seen || {}, wdEpoch: Number(d.paceWdEpoch) || 0, sim: d.sim };
        // P13 (workstream D) — the test club's display key was issued by its own staff: the display may read the test
        // club's own (tester-only) events to build the anonymous clubhouse payload. Only for the test club, only here.
        if (orgId === SANDBOX_ORG_ID && d.env === "test") sbxCaller = Promise.resolve(true);
      } else {
        const a = await accountAuth(env, request); if (!a) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
        const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
        if (!view.ok) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
        info = { acct: a.id, env: view.org?.env, club: view.org?.branding?.displayName || view.org?.name, pace: view.pace, events: view.events || [], links: view.paceLinks || [], seen: view.rangerSeen || {}, wdEpoch: Number(view.paceWdEpoch) || 0, sim: view.sim };
      }
      const pb = await publicBoard(orgId, info); if (pb.no) return pb.no;
      return Response.json(pb.pay, { headers: { "cache-control": "no-store" } });
    }

    // ---- DISPLAY-B — the course is permanent; live activity is an overlay (worker/displayCourse.ts) ----
    // One authorization for every display read: a signed-in member of the club (staff preview, Live Course) or the
    // club's display key (x-tv-key; same hash check, same wrong-key budget as the pace board). Returns the club facts
    // the Worker needs, or the refusal.
    const displayAuth = async (orgId: string, bucket: string): Promise<{ info: any } | { deny: Response }> => {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return { deny: Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 }) };
      const ipk = clientIp(request);
      const rl = await rateLimited(env, [{ key: `${bucket}:ip:` + ipk, windowMs: 60000, max: 30 }]);
      if (rl.limited) return { deny: Response.json({ ok: false, error: "rate_limited" }, { status: 429 }) };
      const key = request.headers.get("x-tv-key") || "";
      if (key) {
        const badB = { key: "tvbad:ip:" + ipk, windowMs: 600000, max: 10 };
        if (await rateOver(env, badB)) return { deny: Response.json({ ok: false, error: "rate_limited" }, { status: 429 }) };
        const r = key.length > 100 || !/^[A-Za-z0-9]+$/.test(key) ? null : await orgStub(orgId).fetch("https://do/tv-key-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: await sha256Hex("tv:" + key) }) });
        const d: any = r ? await r.json().catch(() => ({})) : {};
        if (!d.ok) { await rateLimited(env, [badB]).catch(() => null); return { deny: Response.json({ ok: false, error: "forbidden" }, { status: 403 }) }; }
        // P13 (workstream D) — as on /tv: the test club's own display key may read the test club's (tester-only) events.
        if (orgId === SANDBOX_ORG_ID && d.env === "test") sbxCaller = Promise.resolve(true);
        return { info: { tvHash: await sha256Hex("tv:" + key), env: d.env, club: d.club, pace: d.pace, events: d.events, links: d.paceLinks || [], seen: d.seen || {}, wdEpoch: Number(d.paceWdEpoch) || 0, displayCourse: d.displayCourse || null, displayCourses: d.displayCourses || [], sim: d.sim, staff: false, role: null } };
      }
      const a = await accountAuth(env, request); if (!a) return { deny: Response.json({ ok: false, error: "unauthorized" }, { status: 401 }) };
      const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
      if (!view.ok) return { deny: Response.json({ ok: false, error: "forbidden" }, { status: 403 }) };
      return { info: { acct: a.id, env: view.org?.env, club: view.org?.branding?.displayName || view.org?.name, pace: view.pace, events: view.events || [], links: view.paceLinks || [], seen: view.rangerSeen || {}, wdEpoch: Number(view.paceWdEpoch) || 0, displayCourse: view.displayCourse || null, displayCourses: view.displayCourses || [], sim: view.sim, staff: true, role: view.role || null } };
    };
    // The club's display course as a catalog reference. The test club's course is always its own synthetic course
    // (decided here, from the club's id and env; it cannot be pointed at a real course, and no real club at it).
    const displayCourseOf = async (orgId: string, info: any): Promise<(DisplayCourseRef & { test?: boolean }) | null> => {
      if (orgId === SANDBOX_ORG_ID) {
        if (String(info.env) !== "test") return null;
        const sb: any = await (await catalog(env).fetch("https://do/sandboxcourse", { method: "POST", body: JSON.stringify({}) })).json().catch(() => null);
        return sb && sb.course && validCourseId(sb.course.id) ? { cid: sb.course.id, name: SANDBOX_NAME, at: [Number(sb.course.lat), Number(sb.course.lng)], test: true } : null;
      }
      const dc = info.displayCourse;
      return dc && validCourseId(dc.cid) ? refOf(dc) : null;
    };
    const refOf = (dc: any): DisplayCourseRef => ({ cid: dc.cid, name: String(dc.name || "Course"), at: Array.isArray(dc.at) ? dc.at : null, auto: !!dc.auto, layout: validLayout(dc.layout) ? dc.layout : null });
    // GAP3 — a club may list several courses / layouts for its displays. A display names the one it shows with
    // ?c=<cid>[/n:<nine>+<nine>]. A DISPLAY KEY may only name a listed course (anything else falls back to the club's
    // default, so a stale link keeps working); a signed-in MEMBER (Live Course) may also name the catalog course of a
    // round being played, which the catalog then has to confirm. The test club is always its own synthetic course.
    const listedCourses = (orgId: string, info: any): DisplayCourseRef[] => orgId === SANDBOX_ORG_ID ? [] : (Array.isArray(info.displayCourses) ? info.displayCourses : []).filter((x: any) => x && validCourseId(x.cid)).map(refOf);
    const chosenCourse = async (orgId: string, info: any, c: string | null): Promise<{ dc: (DisplayCourseRef & { test?: boolean }) | null; adhoc: boolean }> => {
      const def = await displayCourseOf(orgId, info).catch(() => null);
      if (!c || orgId === SANDBOX_ORG_ID) return { dc: def, adhoc: false };
      const i = c.indexOf("/"); const cid = i < 0 ? c : c.slice(0, i), lay = i < 0 ? null : c.slice(i + 1);
      if (!validCourseId(cid) || (lay != null && !validLayout(lay))) return { dc: def, adhoc: false };
      const hit = listedCourses(orgId, info).find((x) => x.cid === cid && (x.layout || null) === lay);
      if (hit) return { dc: hit, adhoc: false };
      if (info.staff) return { dc: { cid, name: "", at: null, layout: lay }, adhoc: true };
      return { dc: def, adhoc: false };
    };
    const courseList = (orgId: string, info: any) => listedCourses(orgId, info).map((x) => ({ id: displayCourseKey(x), name: x.name, layout: x.layout ? layoutLabel(x.layout) : null }));

    // The live overlay for a display: exactly the public pace payload (/tv, unchanged) plus the tracking numbers that
    // may be drawn on the course and the count of groups out. No coordinate, name, group id or code is added.
    const odisp = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/display$/);
    if (odisp && request.method === "GET") {
      const orgId = odisp[1];
      const au = await displayAuth(orgId, "tv"); if ("deny" in au) return au.deny;
      const info = au.info;
      const { dc } = await chosenCourse(orgId, info, url.searchParams.get("c"));
      const pb = await publicBoard(orgId, info); if (pb.no) return pb.no;
      const { pay, field, tv, rounds } = pb;
      // GAP3 — each marker carries the hole it is drawn on ON THIS DISPLAY'S layout (composed nines: translated through
      // the nine the group is playing). Still a tracking number and a hole number: nothing else.
      const mh = displayMarkerHoles(field.groups, tv, rounds, dc);
      return Response.json({ ...pay, groups: pay.rows.filter((r: any) => r.hole != null).length, markers: mh.map((m) => m.no), markerHoles: mh.map((m) => m.hole) }, { headers: { "cache-control": "no-store" } });
    }

    // GAP3 — the display's push socket (subprotocols "gs2-spect.1", "k.<display key>"). The key is checked at the club,
    // which holds the socket itself: rotating or disabling the key closes it at once. It carries only "re-read now".
    const odlive = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/display-live$/);
    if (odlive) {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return Response.json({ ok: false, error: "upgrade-required" }, { status: 426 });
      const prot = (request.headers.get("sec-websocket-protocol") || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!prot.includes("gs2-spect.1")) return Response.json({ ok: false, error: "protocol" }, { status: 400 });
      const ipk = clientIp(request);
      if ((await rateLimited(env, [{ key: "displive:ip:" + ipk, windowMs: 60000, max: 20 }])).limited) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
      const key = (prot.find((x) => x.startsWith("k.")) || "").slice(2);
      const badB = { key: "tvbad:ip:" + ipk, windowMs: 600000, max: 10 };
      if (await rateOver(env, badB)) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
      if (!key || key.length > 100 || !/^[A-Za-z0-9]+$/.test(key)) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const r = await orgStub(odlive[1]).fetch("https://do/display-connect", { headers: { Upgrade: "websocket", "x-disp-hash": await sha256Hex("tv:" + key), "sec-websocket-protocol": "gs2-spect.1" } });
      if (r.status !== 101) { if (r.status === 403) await rateLimited(env, [badB]).catch(() => null); return Response.json({ ok: false, error: r.status === 403 ? "forbidden" : "busy" }, { status: r.status === 403 ? 403 : 503 }); }
      return r;
    }

    // The course itself. Loaded by catalog identity through the shared-map path golfers use; independent of rounds.
    const ocmap = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/course-map$/);
    if (ocmap && request.method === "GET") {
      const orgId = ocmap[1];
      const au = await displayAuth(orgId, "tvmap"); if ("deny" in au) return au.deny;
      const info = au.info; const H = { "cache-control": "private, no-store" };
      const ch = await chosenCourse(orgId, info, url.searchParams.get("c"));
      let dc = ch.dc; const canSet = !!info.staff && can(info.role, "runBoard");
      const list = () => { const l = courseList(orgId, info); return l.length > 1 ? { courses: l } : {}; };
      // Nothing chosen yet: adopt the catalog course of the club's most recent OWN event (never a shared round, never
      // the test course, never a typed course). Remembered once; staff can change it.
      if (!dc && orgId !== SANDBOX_ORG_ID && String(info.env || "prod") !== "test") {
        const own = (info.events || []).filter((e: any) => e && (e.type === "outing" || e.type === "tournament") && /^[A-Z0-9]{3,12}$/.test(String(e.code || ""))).sort((x: any, y: any) => (Number(y.createdAt) || 0) - (Number(x.createdAt) || 0)).slice(0, 3);
        for (const e of own) {
          try {
            const pr = await paceRead(env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(e.code))), { positions: false, progress: false });
            const st: any = pr?.state; const mi = st && st.orgId === orgId ? courseMapIdent({ courseId: st.courseId, layout: st.courseLayout, nines: st.nines }) : null;
            if (!mi || mi.layout) continue;
            const idn = await mapIdentFor(env, NaN, NaN, mi.cid, null);
            if (!idn || idn.sandbox !== false) continue;
            const sv: any = await (await orgStub(orgId).fetch("https://do/display-course-auto", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cid: idn.cid, name: idn.name, at: idn.at }) })).json().catch(() => null);
            if (sv && sv.ok && sv.displayCourse) { dc = { cid: sv.displayCourse.cid, name: sv.displayCourse.name, at: sv.displayCourse.at, auto: !!sv.displayCourse.auto }; break; }
          } catch { /* next event */ }
        }
      }
      if (!dc) return Response.json({ ok: true, state: "unset", course: null, map: null, canSet, ...list() }, { headers: H });
      const ident = await mapIdentFor(env, NaN, NaN, dc.cid, dc.layout || null);
      // The catalog must confirm the identity, and confirm it is (test club) / is not (every other club) the test course.
      if (!ident || (ident.sandbox === true) !== !!dc.test) return Response.json({ ok: true, state: "unavailable", course: { name: dc.name, test: !!dc.test, auto: !!dc.auto, id: displayCourseKey(dc) }, map: null, canSet, ...list() }, { headers: H });
      const nHoles = dc.layout ? dc.layout.slice(2).split("+").length * 9 : (ident.holes || 0); // composed nines: nine holes each, in play order
      const course = { name: ident.name || dc.name, holes: nHoles, test: !!ident.sandbox, auto: !!dc.auto, ...(dc.layout ? { layout: layoutLabel(dc.layout) } : {}), id: displayCourseKey(dc) };
      if (!ident.at) { // a catalog course with no saved location: nothing can be asked for; file it once (Mapping Center)
        if (!ident.sandbox) ctx.waitUntil(catalog(env).fetch("https://do/mc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "nolocation", cid: ident.cid }) }).catch(() => null));
        return Response.json({ ok: true, state: "unmapped", course, map: null, canSet, ...list() }, { headers: H });
      }
      // A display re-reads its course for as long as it is on. The catalog is asked every time (a published map shows
      // at once); the map PROVIDER is asked at most once per window for a course it had nothing for / could not serve.
      // One memo per catalog identity (course id, plus the composed layout this display shows), shared with the
      // round-creation warm-up (provNegRead / provNegWrite above).
      const negId = { cid: ident.cid, layout: dc.layout || null };
      const neg = await provNegRead(negId);
      const deps = mapDeps(env, ctx);
      const L = await loadCourseMap(neg ? depsWithoutProvider(deps, neg) : deps, { lat: ident.at[0], lng: ident.at[1], wantHoles: nHoles, course: null, ident });
      if (!neg || L.map?.available) mcObserve(env, ctx, ident, L, "display"); // Mapping Center: what this display met (deduplicated there; no request of its own)
      if (!neg) { const w = provNegWrite(negId, L, env); if (w) ctx.waitUntil(w); }
      let served: any = L.map ? JSON.parse(JSON.stringify(L.map)) : null;
      if (served && served.available) {
        stampAssoc(served, L.card, L.verified, { authCard: !!L.card, integ: L.integ, cardRev: L.cardRev, idKey: L.idKey, banked: L.source !== "live" || L.banked });
        served = enforceHolds(served, false, true); // a display never claims it can apply holds itself: held holes arrive empty
      }
      const drawn = projectDisplayMap(served, nHoles);
      const state = displayStateOf(served, drawn, ident.name, L.source === "saved" && L.prov === "admin");
      return Response.json({ ok: true, state, course, map: state === "mapped" ? drawn : null, held: state === "mapped" ? drawn.held : [], canSet, ...list() }, { headers: H });
    }

    // GAP3 — branding of the tournaments a clubhouse display is showing, by the display's opaque board id (never a code).
    const otvb = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tv-brand$/);
    if (otvb && request.method === "GET") {
      const orgId = otvb[1];
      const au = await displayAuth(orgId, "tvmap"); if ("deny" in au) return au.deny;
      const boards = await tvTourBoards(env, orgId, { env: String(au.info.env || "prod"), events: au.info.events || [] });
      const brands: Record<string, any> = {};
      for (const c of tvCodes({ env: String(au.info.env || "prod"), events: au.info.events || [] })) { const sid = await tvSid(orgId, c); if (!boards.some((b: any) => b.sid === sid)) continue; const br = await roundBrand(env, c); if (br) brands[sid] = br; }
      return Response.json({ ok: true, brands }, { headers: { "cache-control": "no-store" } });
    }
    // GAP3 — what a tournament's spectator page shows besides the board: the event's branding and the course it is
    // played on, as the same drawing the clubhouse displays use (shared-map path, holds applied, no yardage). The same
    // key check as the board itself; no golfer is placed on this map (the page holds no location consent of anybody).
    const owx = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/watch-extras$/);
    if (owx && request.method === "GET") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      const orgId = owx[1]; const ipk = clientIp(request);
      if ((await rateLimited(env, [{ key: "twx:ip:" + ipk, windowMs: 60000, max: 30 }])).limited) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
      const badB = { key: "twatchbad:ip:" + ipk, windowMs: 600000, max: 10 };
      if (await rateOver(env, badB)) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
      const deny = async () => { await rateLimited(env, [badB]).catch(() => null); return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); };
      const key = request.headers.get("x-watch-key") || "";
      if (!key || key.length > 64 || !/^[A-Za-z0-9]+$/.test(key)) return deny();
      const hash = await sha256Hex("tspec:" + key);
      const p: any = await (await orgStub(orgId).fetch("https://do/tour-spec-get", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash }) })).json().catch(() => ({}));
      if (!p.ok || !p.code) return deny();
      const grs = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(p.code)));
      const st: any = await (await grs.fetch("https://do/")).json().catch(() => null);
      if (!st || !st.tournament || st.retired || String(st.orgId || "") !== orgId || !(String(st.env || "prod") === "test" || env.COURSE_MGMT === "ga")) return deny();
      const sp = await grs.fetch("https://do/tour/x/spectate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash }) }).catch(() => null);
      if (!sp || !sp.ok) return deny(); // the event's own record must still hold this key (revoked / rotated: refused)
      const brand = await roundBrand(env, String(p.code));
      let course: any = { state: "unset", course: null, map: null };
      const cr: any = await (await grs.fetch("https://do/tour/x/course-ref", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash }) })).json().catch(() => ({}));
      const mi = courseMapIdent({ courseId: st.courseId || cr?.courseId, layout: st.courseLayout, nines: st.nines || cr?.nines });
      const ident = mi && String(st.env || "prod") !== "test" ? await mapIdentFor(env, NaN, NaN, mi.cid, mi.layout) : null;
      if (ident && ident.sandbox === false && ident.at) {
        const nHoles = mi!.layout ? mi!.layout.slice(2).split("+").length * 9 : (ident.holes || 0);
        // saved maps only: a spectator page never causes a provider request of its own
        const L = await loadCourseMap({ ...mapDeps(env, ctx), live: async () => Response.json({ available: false, reason: "no-geometry" }), metric: undefined }, { lat: ident.at[0], lng: ident.at[1], wantHoles: nHoles, course: null, ident });
        let served: any = L.map ? JSON.parse(JSON.stringify(L.map)) : null;
        if (served && served.available) { stampAssoc(served, L.card, L.verified, { authCard: !!L.card, integ: L.integ, cardRev: L.cardRev, idKey: L.idKey, banked: true }); served = enforceHolds(served, false, true); }
        const drawn = projectDisplayMap(served, nHoles); const state = displayStateOf(served, drawn, ident.name, L.source === "saved" && L.prov === "admin");
        course = { state, course: { name: ident.name || String(st.courseName || "Course"), holes: nHoles, test: false, ...(mi!.layout ? { layout: layoutLabel(mi!.layout) } : {}) }, map: state === "mapped" ? drawn : null };
      }
      return Response.json({ ok: true, brand, ...course }, { headers: { "cache-control": "private, no-store" } });
    }
    // GAP3 — club staff who manage events set an event's title banner and leaderboard sponsor (tournaments and outings
    // owned by this club). Validated by the same server-side rules as the organizer sheet (worker/sponsorSanitize.ts).
    const oeb = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/event-brand\/([A-Za-z0-9]{3,12})$/);
    if (oeb && (request.method === "POST" || request.method === "GET")) {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "not-enabled" }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
      const orgId = oeb[1], code = oeb[2].toUpperCase();
      const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json().catch(() => null);
      if (!view || !view.ok || !can(view.role, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      if (!(view.events || []).some((e: any) => String(e.code).toUpperCase() === code && (e.type === "tournament" || e.type === "outing"))) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const grs = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
      if (request.method === "GET") return Response.json({ ok: true, brand: await roundBrand(env, code) }, { headers: { "cache-control": "no-store" } });
      if (Number(request.headers.get("content-length") || 0) > 400_000) return Response.json({ ok: false, error: "too-large", detail: "request" }, { status: 413 });
      const body = await request.text(); if (body.length > 400_000) return Response.json({ ok: false, error: "too-large", detail: "request" }, { status: 413 });
      let b: any = null; try { b = JSON.parse(body); } catch { /* */ }
      if (!b || typeof b !== "object") return Response.json({ ok: false, error: "bad-shape" }, { status: 400 });
      const r = await grs.fetch("https://do/setsponsors", { method: "POST", headers: { "content-type": "application/json", "x-brand-org": orgId }, body: JSON.stringify({ sponsors: { title: b.title, banner: b.banner ?? null } }) });
      if (r.status === 401) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const d: any = await r.json().catch(() => ({}));
      return Response.json(d.ok ? { ok: true, brand: await roundBrand(env, code) } : { ok: false, error: d.error || "bad-shape", detail: d.detail }, { status: d.ok ? 200 : r.status === 410 ? 410 : 400, headers: { "cache-control": "no-store" } });
    }

    // Staff choose (or clear) the club's display course. The id is resolved by the catalog here; the club keeps the
    // canonical id, the catalog's name and coordinate, nothing the request said.
    const odc = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/display-course$/);
    if (odc && request.method === "POST") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const b = await request.json<any>().catch(() => ({}));
      // Membership first: someone who is not in this club learns nothing here (not even whether a course id exists, or
      // that this is the test club). The club's own object still checks the live role when the choice is stored.
      { const mv: any = await (await orgStub(odc[1]).fetch("https://do/get", { headers: { "x-actor": a.id } })).json().catch(() => null);
        if (!mv || !mv.ok) return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); }
      if (odc[1] === SANDBOX_ORG_ID) return Response.json({ ok: false, error: "The test club always shows its own test course." }, { status: 409 });
      if (b?.action === "clear") { const r = await orgFwd(odc[1], "/display-course", a.id, { action: "clear" }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } }); }
      if (b?.action === "remove") { // GAP3: take one listed course / layout off the club's displays
        if (!validCourseId(b?.courseId) || (b.layout != null && !validLayout(b.layout))) return Response.json({ ok: false, error: "Choose a course from the list." }, { status: 400 });
        const r = await orgFwd(odc[1], "/display-course", a.id, { action: "remove", cid: b.courseId, layout: b.layout || null }); return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      if (!validCourseId(b?.courseId)) return Response.json({ ok: false, error: "Choose a course from the list." }, { status: 400 });
      if (b.layout != null && !validLayout(b.layout)) return Response.json({ ok: false, error: "Choose the nines from the list." }, { status: 400 });
      // GAP3 — the catalog is the authority on a layout too: the nines named must be this course's own, and a facility
      // of more than two named nines has no whole-course map (the nines shown must be chosen).
      const idn = await mapIdentFor(env, NaN, NaN, b.courseId, b.layout || null);
      if (!idn || idn.sandbox !== false) return Response.json({ ok: false, error: "That course could not be confirmed. Try again." }, { status: 422 });
      const r = await orgFwd(odc[1], "/display-course", a.id, { cid: idn.cid, name: idn.name, at: idn.at, layout: b.layout || null, add: b.add === true });
      return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
    }

    // F-D — create/rotate (or disable) the public display link. The key is minted here, returned ONCE, and
    // only its hash is stored by the Org DO (which enforces runBoard for the live actor role).
    const otvk = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/tv-key$/);
    if (otvk && request.method === "POST") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const b = await request.json<any>().catch(() => ({}));
      if (b?.action === "disable") { const r = await orgFwd(otvk[1], "/tv-key", a.id, { action: "disable" }); const t = await r.text(); if (r.ok) await tvRevokeAll(env, otvk[1], a.id, null); return new Response(t, { status: r.status, headers: { "content-type": "application/json" } }); } // CUP9: live display sockets closed
      const key = genCode(24);
      const r = await orgFwd(otvk[1], "/tv-key", a.id, { hash: await sha256Hex("tv:" + key) });
      const d: any = await r.json().catch(() => ({}));
      if (!d.ok) return Response.json(d, { status: r.status });
      await tvRevokeAll(env, otvk[1], a.id, await sha256Hex("tv:" + key)); // CUP9: sockets on the old key close
      return Response.json({ ok: true, key }, { headers: { "cache-control": "no-store" } });
    }

    // ---- F2: rounds shared with a club for pace (everyday / league rounds, Ryder Cups) ----
    // Consent is two-sided: the CLUB must accept shared rounds (pace settings, off by default) and the round's
    // HOST (host token) or the Cup's COMMISSIONER (admin token) attaches it. The credential is verified at the
    // round's / Cup's own Durable Object, which also stores the consent record that every later read
    // re-checks; the club keeps only a code list. Detaching deletes the consent and every recorded stamp.
    // Sandbox isolation: the round's environment must equal the club's (a casual round is production, so the
    // GSS Test Golf Club can never receive one); Cups are production-only.
    const pshare = path.match(/^\/api\/(round|cup)\/([A-Za-z0-9]+)\/pace-share$/);
    if (pshare && request.method === "POST") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const rl = await rateLimited(env, [{ key: "paceshare:ip:" + clientIp(request), windowMs: 600000, max: 20 }]);
      if (rl.limited) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
      const kind = pshare[1], code = pshare[2].toUpperCase();
      const b = await request.json<any>().catch(() => ({}));
      const orgId = String(b?.orgId || "");
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(orgId)) return Response.json({ ok: false, error: "bad-org" }, { status: 400 });
      const token = String(b?.token || "").slice(0, 80);
      const on = b?.on !== false;
      const info: any = await (await orgStub(orgId).fetch("https://do/pace-share-info")).json().catch(() => ({}));
      if (!info?.ok) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      if (on && !info.open) return Response.json({ ok: false, error: "not-accepting", message: "This club is not accepting shared rounds." }, { status: 403 });
      if (kind === "cup" && on && String(info.env || "prod") !== "prod") return Response.json({ ok: false, error: "env" }, { status: 403 });
      const att = kind === "cup"
        ? await env.CUP_EVENT.get(env.CUP_EVENT.idFromName(code)).fetch("https://do/pace-attach", { method: "POST", headers: { "content-type": "application/json", ...(await (async () => { const pa = await accountAuth(env, request); return pa ? { "x-cup-acct": pa.id } : {}; })()) }, body: JSON.stringify({ token, orgId, on }) }) // P10-G: verified presenter for a staff grant
        : await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)).fetch("https://do/pace-attach", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, orgId, on, env: String(info.env || "prod"), ...(await (async () => { // [INTEL-NAV] the sharer's VERIFIED account + their player key: lets the club count the group once
          if (!request.headers.get("x-account-id")) return {};
          const sa = await accountAuth(env, request); if (!sa) return {};
          // [INTEL-NAV x COURSE-COMP] a private tournament has no host token on the organizer's device: its organizer
          // (one-way key match, the same check as /organize) consents instead. Never a club tournament.
          let organizer = false;
          if (b?.organize === true) { try { const st: any = await (await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)).fetch("https://do/")).json(); organizer = !!st?.tournament && !st.orgId && !st.tourParent && golferOrganizer(ownerOf("tournament", st), await organizerKey(sa.id)); } catch { organizer = false; } }
          return on ? { acct: sa.id, pid: String(b?.pid || "").slice(0, 24), sk: String(b?.sk || "").slice(0, 80), ...(organizer ? { organizer: true } : {}) } : (organizer ? { organizer: true } : {});
        })()) }) });
      const d: any = await att.json().catch(() => ({}));
      if (!d.ok) return Response.json({ ok: false, error: d.error || "refused" }, { status: att.status === 200 ? 400 : att.status });
      if (on) { const r: any = await (await orgStub(orgId).fetch("https://do/pace-link-add", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: kind, code, epoch: Number.isFinite(Number(d.epoch)) ? Number(d.epoch) : null }) })).json().catch(() => ({})); if (!r.ok) { await paceDetach(env, kind, code, orgId); return Response.json({ ok: false, error: r.error || "refused", ...(r.error === "not-accepting" ? { message: "This club is not accepting shared rounds." } : {}) }, { status: 403 }); } } // P15: the club refused at the last step, so the round keeps nothing for it
      else await orgStub(orgId).fetch("https://do/pace-link-remove", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => null);
      return Response.json({ ok: true, shared: on, club: info.club || null }, { headers: { "cache-control": "no-store" } });
    }
    // Public: the club name for the golfer's "share pace" screen, only while the club accepts shares.
    const pinfo = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/pace-share-info$/);
    if (pinfo && request.method === "GET") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const rl = await rateLimited(env, [{ key: "paceinfo:ip:" + clientIp(request), windowMs: 60000, max: 30 }]);
      if (rl.limited) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
      const d: any = await (await orgStub(pinfo[1]).fetch("https://do/pace-share-info")).json().catch(() => ({}));
      return Response.json({ ok: !!d.ok, open: !!d.open, club: d.club || null }, { status: d.ok ? 200 : 404, headers: { "cache-control": "no-store" } });
    }
    // Staff: remove a shared round from the club's board (runBoard, enforced by the Org DO).
    const plinks = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/pace-links$/);
    if (plinks && request.method === "POST") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const b = await request.json<any>().catch(() => ({}));
      // [INTEL-NAV] staff hold the alias; the Org DO (which enforces runBoard) works on the real code.
      const pv: any = await (await orgStub(plinks[1]).fetch("https://do/get", { headers: { "x-actor": a.id } })).json().catch(() => ({}));
      const pcode = await unalias(plinks[1], pv?.paceLinks || [], String(b?.code || ""));
      const r = await orgFwd(plinks[1], "/pace-links", a.id, { code: pcode });
      const d: any = await r.json().catch(() => ({}));
      // WS-F — staff removal also ends recording at the round / Cup: its attachment to THIS club and every
      // stamp it recorded for the club are deleted (a round attached to another club is untouched).
      if (d?.ok && d.removed && /^[A-Z0-9]{3,12}$/.test(String(d.removed.code || ""))) {
        await paceDetach(env, d.removed.type, d.removed.code, plinks[1]);
      }
      return Response.json(scrubCodes(d, await aliasMap(plinks[1], [...(pv?.paceLinks || []), ...(d?.removed ? [d.removed] : [])], pv?.events)), { status: r.status, headers: { "cache-control": "no-store" } }); // [INTEL-NAV]
    }

    // F-E — historical pace report (any org member who may view). Recent outings in the org's index (by
    // schedule, else creation), their recorded progression and the ranger audit trail → buildPaceReport.
    const orep = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/reports$/);
    if (orep && request.method === "GET") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = orep[1];
      const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
      if (!view.ok) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const days = Math.max(1, Math.min(180, Number(url.searchParams.get("days")) || 30));
      // A report names its own days (?from=&to= in milliseconds, at most 186 days); without them, the last `days`.
      const now = Date.now(), pf = Number(url.searchParams.get("from")), pt = Number(url.searchParams.get("to")), named = pf > 0 && pt > pf;
      const to = named ? Math.min(pt, now) : now, from = named ? Math.max(pf, to - 186 * 86400000) : to - days * 86400000;
      if (from >= to) return Response.json({ ok: false, error: "bad-days" }, { status: 400 });
      // P18 M6 — beside the same days of the span before (?was=&wasTo=), read in the same answer, so that it says who came back without a name leaving the server.
      const w0 = Number(url.searchParams.get("was")), w1 = Math.min(Number(url.searchParams.get("wasTo")), from - 1), beside = named && w0 > 0 && w1 > w0 && from - w0 <= 62 * 86400000; let since = beside ? w0 : from;
      // F2 — source filter (?src=outing,league,cup,tournament,everyday); absent = every source.
      const srcQ = String(url.searchParams.get("src") || "").split(",").map((x) => x.trim()).filter((x) => (PACE_SOURCES as string[]).includes(x)) as PaceSource[];
      const srcs = new Set<PaceSource>(srcQ.length ? srcQ : PACE_SOURCES);
      const when = (e: any) => Number(e.startsAt ?? e.createdAt) || 0;
      // P18A — every event the club runs is read, leagues and Ryder Cups as well, and a round counts in the days it was played: a tournament may go on for two weeks,
      // and an event without a time is found by its scores. Made-up activity of the test club is never in a report.
      const evs: any[] = view.events || [], near = (e: any) => (e.startsAt ? when(e) >= since - (e.type === "tournament" ? 14 * 86400000 : 0) : when(e) >= since - 186 * 86400000) && when(e) <= to, CAP = 80;
      const mine = () => evs.filter((e: any) => ((e.type === "outing" && srcs.has("outing")) || (e.type === "tournament" && srcs.has("tournament"))) && near(e)).sort((x: any, y: any) => when(y) - when(x)); let owned0 = mine(); if (beside && owned0.length > CAP) { since = from; owned0 = mine(); } // (too many to read both: the report itself comes first)
      const owned = owned0.slice(0, CAP), others = evs.filter((e: any) => (e.type === "league" && srcs.has("league")) || (e.type === "cup" && srcs.has("cup")));
      const links = (view.paceLinks || []).filter((l: any) => (l.type === "cup" ? srcs.has("cup") : (srcs.has("everyday") || srcs.has("league") || srcs.has("outing") || srcs.has("tournament"))) && (Number(l.at) || 0) <= to);
      const roundsAll = await loadOrgRounds(orgId, String(view.org?.env || "prod"), [...owned, ...others], { positions: false, progress: true, links, since, until: to });
      const rounds0: any = roundsAll.filter((r: any) => { const t = srcs.has(r.src) && !r.simulated && r.state?.retired !== true && r.state?.tourStatus !== "cancelled" ? playedAt(r) : null; return t != null && t >= since && t <= to; }); rounds0._dedup = (roundsAll as any)._dedup; // [INTEL-NAV]
      const au: any = await (await orgStub(orgId).fetch("https://do/ranger-audit", { headers: { "x-actor": a.id } })).json().catch(() => ({}));
      const amapR = await aliasMap(orgId, view.paceLinks || [], view.events); // [INTEL-NAV]
      const { rounds: both, may } = await lastCheck(orgId, Number(view.paceWdEpoch) || 0, rounds0, request, { acct: a.id }), rounds = both.filter((r: any) => playedAt(r)! >= from), earlier = both.filter((r: any) => { const t = playedAt(r)!; return t >= w0 && t <= w1; }); // [WS-CID consent] last wait before the answer (P15)
      const no = notStaff(may); if (no) return no;
      const set = normPaceSettings(view.pace), log = Array.isArray(au?.audit) ? au.audit : [], report = publishable(buildPaceReport(rounds, set, log, { from, to }));
      const before = beside && since < from ? beforeOf(report, rounds, earlier, set, log, { from: w0, to: w1 }, Object.fromEntries(evs.filter((e: any) => e.series).map((e: any) => [e.code, e.series]))) : null;
      // Scoring statistics are aggregates over eligible individual cards only (computed here, server-side);
      // no card, name or single golfer's score is returned.
      // P16 — only the club's own events. A shared round, a club league round still in play and a Ryder Cup are here for pace
      // ("never names, scores or locations", PaceShare): their scores are not read, not even for an average.
      const scoring = buildScoringStats(rounds.filter((r: any) => !r.paceOnly && !r._club));
      return Response.json(scrubCodes({ ok: true, days, sources: [...srcs], from, to, capped: owned0.length > owned.length ? { shown: owned.length, of: owned0.length } : null, report, before, scoring, dedup: (rounds0 as any)._dedup ? { ...(rounds0 as any)._dedup, both: !!before } : null }, amapR), { headers: { "cache-control": "no-store" } });
    }

    // P16 — Course Intelligence: totals about the club's own course from its own events (rules in lib/courseIntel). Read
    // only when someone opens or filters it; nothing is stored and nothing is polled.
    const ointel = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/intel$/);
    if (ointel && request.method === "GET") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = ointel[1], q = url.searchParams;
      const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
      if (!view.ok) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const orgEnv = String(view.org?.env || "prod"), now = Date.now(), DAYMS = 86400000, MAXDAYS = 400, home = String(q.get("tz") || "").slice(0, 64);
      const day = (v: string | null, end: boolean) => { const t = /^\d{4}-\d{2}-\d{2}$/.test(v || "") ? Date.parse(v + "T00:00:00Z") : NaN; if (Number.isFinite(t) && validTz(home)) { const x = new Date(t); return midnightIn(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate() + (end ? 1 : 0), home) - (end ? 1 : 0); } return Number.isFinite(t) ? t + (end ? DAYMS - 1 : 0) + (Math.max(-840, Math.min(840, Number(q.get("off")) || 0))) * 60000 : null; };
      const to = Math.min(day(q.get("to"), true) ?? now, now), from = Math.max(day(q.get("from"), false) ?? to - Math.max(1, Math.min(MAXDAYS, Number(q.get("days")) || 90)) * DAYMS, to - MAXDAYS * DAYMS);
      const when = (e: any) => Number(e.startsAt ?? e.createdAt) || 0, inAt = (e: any) => when(e) >= from && when(e) <= to;
      const CAP = 80, mine = (view.events || []).filter((e: any) => (e.type === "outing" || e.type === "tournament") && inAt(e)).sort((x: any, y: any) => when(y) - when(x)), others = (view.events || []).filter((e: any) => e.type === "cup" || e.type === "league");
      const leagues = [...new Set<string>(others.filter((e: any) => e.type === "league").map((e: any) => String(e.code || "").toUpperCase()))].slice(0, 20);
      const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
      const [loaded, wk] = await Promise.all([
        loadOrgRounds(orgId, orgEnv, [...mine.slice(0, CAP), ...others], { positions: false, progress: true, links: view.paceLinks || [], since: from }),
        Promise.all(leagues.map(async (code) => {
          try {
            const d: any = await (await env.LEAGUE.get(env.LEAGUE.idFromName(code)).fetch("https://do/__cards", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ since: iso(from), until: iso(to) }) })).json().catch(() => null);
            const o = d?.ok ? normOwner(d.owner) : null;
            if (!o || o.kind !== "facility" || o.facilityId !== orgId || d.env !== (orgEnv === "test" ? "test" : "prod")) return [];
            return (d.weeks || []).map((w: any) => ({ ...w, league: code, at: Math.min(now, Date.parse(w.date + "T17:00:00Z")) }));
          } catch { return []; }
        })),
      ]);
      const weeks = wk.flat(), ids = [...new Set<string>([...loaded.map((r: any) => r.state?.courseId), ...weeks.flatMap((w: any) => [w.courseId, ...w.cards.map((c: any) => c.played?.courseId)])].filter((x) => typeof x === "string" && x.startsWith("c_")))].slice(0, 200);
      // Without the catalog's word on merged courses and named nines, rounds could be put on the wrong course: no answer.
      const known: any = ids.length ? await catalog(env).fetch(`https://do/canon?ids=${encodeURIComponent(ids.join(","))}`).then((r: Response) => r.json()).catch(() => null) : { ok: true };
      if (!known?.ok) return Response.json({ ok: false, error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
      const amap = await aliasMap(orgId, view.paceLinks || [], view.events);
      const { rounds, may } = await lastCheck(orgId, Number(view.paceWdEpoch) || 0, loaded, request, { acct: a.id }); // consent and role: the last wait before the answer
      const no = notStaff(may); if (no) return no;
      const by = String(q.get("by") || ""), src = String(q.get("src") || "");
      const intel = buildCourseIntel({ rounds, weeks, canon: known.ids, nines: known.nines, pace: normPaceSettings(view.pace), now }, { from, to, tz: String(q.get("tz") || "").slice(0, 64), course: q.get("course") || "", layout: q.get("layout") || "", event: q.get("event") || "", src: (PACE_SOURCES as string[]).includes(src) ? src as PaceSource : "", by: by === "day" || by === "month" || by === "season" ? by : "week" });
      return Response.json(scrubCodes({ ok: true, from, to, capped: mine.length > CAP ? { shown: CAP, of: mine.length } : null, intel }, amap), { headers: { "cache-control": "no-store" } });
    }

    // View one org-owned outing (read-only), with a resource-level ownership check.
    const oview = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/outing\/([A-Za-z0-9]+)$/);
    if (oview && request.method === "GET") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = oview[1], code = oview[2].toUpperCase();
      // Use /meta so we get the org's env alongside the actor's live role (one authoritative call).
      const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
      if (!meta.ok || !can(meta.role, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); // the whole state: only who runs the event
      const rr = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)).fetch("https://do/");
      if (!rr.ok) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      const st: any = await rr.json();
      if (String(st.orgId || "") !== orgId) return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); // ownership
      if (String(st.env || "prod") !== String(meta.env || "prod")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); // env isolation (gap closed)
      if (!st.outing) return Response.json({ ok: false, error: "not-an-outing" }, { status: 403 }); // outing-type
      delete st.positions; return Response.json({ ok: true, state: st }, { headers: { "cache-control": "no-store" } });
    }

    // Stage A.1 — ONE scoped, authorized outing-detail response. Returns only explicitly selected
    // staff-visible fields + aggregate GPS counts (never precise coordinates). Full authorization on
    // every request: account auth, live org membership + "view", orgId ownership, env isolation,
    // outing-type validation; no-store so no sensitive state is retained across org/account changes.
    const odetail = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/outing\/([A-Za-z0-9]+)\/detail$/);
    if (odetail && request.method === "GET") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = odetail[1], code = odetail[2].toUpperCase();
      const view: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json();
      if (!view.ok || !can(view.role, "view")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const orgEnv = String(view.org?.env || "prod");
      // Outing-type validation: the code must be an OUTING indexed to THIS org (not a league/cup/foreign code).
      const ev: any = (view.events || []).find((e: any) => e.code === code && e.type === "outing");
      if (!ev) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code));
      const rr = await stub.fetch("https://do/");
      if (rr.status === 410 && (await rr.clone().json<any>().catch(() => null))?.deleted) { await healIndex(env, orgId, "outing", code); return goneRes("outing"); } // P15-E
      if (!rr.ok) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      const st: any = await rr.json();
      if (String(st.orgId || "") !== orgId) return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); // ownership
      if (String(st.env || "prod") !== orgEnv) return Response.json({ ok: false, error: "forbidden" }, { status: 403 }); // env isolation
      if (!st.outing) return Response.json({ ok: false, error: "not-an-outing" }, { status: 403 });
      // Aggregate, fresh GPS counts only — no coordinates leave the server here. Count fresh fixes for
      // CURRENT roster members only (a removed/foreign id never inflates the count). If the positions
      // read fails, report GPS as UNAVAILABLE rather than an authoritative zero.
      const now = Date.now(); const FRESH_MS = 45000;
      const roster: any[] = Array.isArray(st.players) ? st.players : [];
      const rosterById = new Map(roster.map((p) => [p.id, p]));
      // GPS is only "available" when the positions read actually succeeds AND the payload is well-formed.
      let gpsAvailable = false; let gpsGolfers = 0; const gpsGroups = new Set<string>();
      try {
        const rp = await stub.fetch("https://do/positions");
        if (rp.ok) {
          const pbody: any = await rp.json();
          if (pbody && typeof pbody.positions === "object" && pbody.positions !== null) {
            gpsAvailable = true;
            for (const [pid, p] of Object.entries<any>(pbody.positions)) {
              const pl = rosterById.get(pid);
              if (!pl) continue; // only current roster members
              if (now - (Number(p?.ts) || 0) <= FRESH_MS) {
                gpsGolfers++;
                const g = pl.group;
                if (g != null && g !== "") gpsGroups.add(String(g));
              }
            }
          }
        }
      } catch { gpsAvailable = false; }
      const holes = Array.isArray(st.course) ? st.course.map((h: any) => ({ num: h.num, par: h.par, si: h.si })) : [];
      const outing = {
        code, name: ev.name || st.name || code, orgId, env: orgEnv, outing: true,
        courseName: st.courseName || null, courseWhere: st.courseWhere || null,
        lat: isFinite(st.lat) ? st.lat : null, lng: isFinite(st.lng) ? st.lng : null,
        courseKey: (isFinite(st.lat) && isFinite(st.lng)) ? `${Number(st.lat).toFixed(4)},${Number(st.lng).toFixed(4)}` : null,
        teeName: st.teeName || st.defaultTee || null,
        formats: st.formats || {}, handicapMode: st.handicapMode || "perHole",
        teamMode: st.teamMode || null, teamScores: st.teamScores || {}, teams: st.teams || [], sixesMode: st.sixesMode || null, wolf: st.wolf || {},
        players: roster.map((p: any) => ({ id: p.id, name: p.name, hcp: p.hcp, group: p.group })),
        scores: st.scores || {}, holes, holeCount: holes.length || (Array.isArray(st.course) ? st.course.length : 0),
        createdAt: st.createdAt || null,
        schedule: { startsAt: ev.startsAt ?? null, tz: ev.tz ?? null },
      };
      const gps = gpsAvailable ? { available: true, golfers: gpsGolfers, groups: gpsGroups.size } : { available: false };
      return Response.json({ ok: true, outing, gps, role: view.role, canManageEvents: can(view.role, "manageEvents") }, { headers: { "cache-control": "no-store" } });
    }

    // Stage A.1 — set / edit an outing's schedule (authorized: manageEvents). Verifies the outing belongs
    // to this org + env + is an outing, then records the schedule in the org event index (never on the
    // GolfRound object, so no GPS/scoring/credential path is touched).
    const oschedule = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/outing\/([A-Za-z0-9]+)\/schedule$/);
    if (oschedule && request.method === "POST") {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = oschedule[1], code = oschedule[2].toUpperCase();
      const meta: any = await (await orgStub(orgId).fetch(`https://do/meta?accountId=${encodeURIComponent(a.id)}`)).json();
      if (!meta.ok || !meta.role) return Response.json({ ok: false, error: "not-a-member" }, { status: 403 });
      if (!can(meta.role, "manageEvents")) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      const rr = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)).fetch("https://do/");
      if (!rr.ok) return Response.json({ ok: false, error: "not-found" }, { status: 404 });
      const st: any = await rr.json();
      if (String(st.orgId || "") !== orgId) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      if (String(st.env || "prod") !== meta.env) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
      if (!st.outing) return Response.json({ ok: false, error: "not-an-outing" }, { status: 403 });
      // STRICT validation. Clearing requires an explicit null; a malformed body, wrong types, a missing
      // startsAt, or a scheduled instant without a valid IANA zone are all rejected (400) — never treated
      // as a silent clear.
      const nope = (error: string) => Response.json({ ok: false, error }, { status: 400, headers: { "cache-control": "no-store" } });
      let body: any;
      try { body = await request.json(); } catch { return nope("invalid-body"); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return nope("invalid-body");
      if (!("startsAt" in body)) return nope("missing-startsAt");
      const sa = body.startsAt;
      let startsAt: number | null; let tz = "";
      if (sa === null) { startsAt = null; } // explicit clear
      else {
        if (typeof sa !== "number" || !Number.isFinite(sa) || sa < 0 || sa > 4102444800000) return nope("invalid-startsAt");
        startsAt = sa;
        if (typeof body.tz !== "string" || body.tz === "") return nope("missing-tz");
        try { new Intl.DateTimeFormat("en-US", { timeZone: body.tz }); } catch { return nope("invalid-tz"); }
        tz = body.tz;
      }
      const r = await orgStub(orgId).fetch("https://do/event-schedule", { method: "POST", headers: { "x-actor": a.id, "content-type": "application/json" }, body: JSON.stringify({ code, startsAt, tz }) });
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }

    // NOTE: there is deliberately no public "event-add" route. An org's event index is written only by
    // the server-side outing-create flow (which sets the round's authoritative orgId first), so a client
    // can never inject a false ownership association. Board/outing reads also re-check state.orgId.
    const om = path.match(/^\/api\/org\/([A-Za-z0-9_-]+)\/(get|branding|invite|accept|revoke|setrole|transfer-initiate|transfer-accept|transfer-apply|reset|ranger|pace-settings)$/);
    if (om) {
      if (!env.ORG || (env.COURSE_MGMT !== "pilot" && env.COURSE_MGMT !== "ga")) return Response.json({ ok: false, error: "Course management is not enabled." }, { status: 503 });
      const a = await accountAuth(env, request); if (!a) return new Response("Unauthorized", { status: 401 });
      const orgId = om[1], action = om[2];
      if (action === "get" && request.method === "GET") {
        const r = await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } });
        // [INTEL-NAV] shared rounds' codes never reach staff (links, ranger contacts and sightings carry the alias).
        const gv: any = await r.json().catch(() => ({}));
        // The account's own list of clubs (a convenience copy, never an authority) follows the club's answer: a club
        // that refuses this account is taken off the list, and a changed role is corrected. Removal by the club's owner
        // cannot write to the removed person's account, so the list was left naming a club they could no longer open
        // and Course Management stopped on "could not be loaded" for them.
        if (r.status === 403 || (gv && gv.ok && typeof gv.role === "string")) {
          try {
            const mine: any[] = ((await (await a.stub.fetch("https://do/orgs", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: "{}" })).json()) as any)?.orgs || [];
            const row = mine.find((o) => o && o.orgId === orgId);
            if (row && r.status === 403) await a.stub.fetch("https://do/orgs", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ removeId: orgId }) });
            else if (row && r.status !== 403 && row.role !== gv.role) await a.stub.fetch("https://do/orgs", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ setRole: { orgId, role: gv.role } }) });
          } catch { /* the list is only a convenience; the club's own answer stands */ }
        }
        // PREMIUM — the staff roster shows people, not account ids. Only the owner and administrators (who manage the
        // roster) are sent the display names of the club's own members; nothing else about those accounts is read.
        if (gv && gv.ok && (gv.role === "owner" || gv.role === "admin") && gv.members && typeof gv.members === "object") {
          const ids = Object.keys(gv.members).slice(0, 60); const names: Record<string, string> = {};
          await Promise.all(ids.map(async (id) => { try { const j: any = await (await env.USER_PROFILE.get(env.USER_PROFILE.idFromName(id)).fetch("https://do/ident")).json(); if (j && typeof j.name === "string" && j.name.trim()) names[id] = j.name.trim().slice(0, 60); } catch { /* shown as "Staff member" */ } }));
          gv.memberNames = names;
        }
        return Response.json(scrubCodes(gv, await aliasMap(orgId, gv?.paceLinks || [], gv?.events)), { status: r.status });
      }
      if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
      const b = await request.json<any>().catch(() => ({}));
      // GAP-4f — club staff changes are on record in the platform audit store (mapaudit, key "org:<club>"): who did
      // what to whom, never the invite code itself. Written after the answer; a failed write never fails the change.
      const staffAudit = (op: string, detail: Record<string, unknown>) => ctx.waitUntil(adminAuthCall(env, { op: "audit", auditOp: "staff-" + op, key: "org:" + orgId, by: "acct:" + a.id, detail }));
      if (action === "invite") {
        const r = await orgFwd(orgId, "/invite", a.id, { role: b.role, code: genCode(8), expiresAt: Date.now() + 7 * 86400000 });
        const txt = await r.text(); let dj: any = null; try { dj = JSON.parse(txt); } catch { /* */ }
        if (dj && dj.ok) staffAudit("invite", { role: String(b.role || "") });
        return new Response(txt, { status: r.status, headers: { "content-type": "application/json" } });
      }
      if (action === "accept") {
        // GAP-4f — wrong invite codes: 10 an hour per account and 100 an hour per club, counted on WRONG codes only
        // and checked before the code is looked at. Fails open. A correct code is never counted.
        const badA = { key: "orgacc-bad:acct:" + a.id, windowMs: 3600000, max: 10 }, badO = { key: "orgacc-bad:org:" + orgId, windowMs: 3600000, max: 100 };
        if ((await rateOver(env, badA).catch(() => false)) || (await rateOver(env, badO).catch(() => false))) return Response.json({ ok: false, error: "rate-limited", message: "Too many wrong invite codes. Try again later, or ask the club for a new invite." }, { status: 429 });
        const r: any = await (await orgStub(orgId).fetch("https://do/accept", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: b.code, accountId: a.id }) })).json();
        if (r.ok) staffAudit("accept", { role: String(r.role || "") }); else await rateLimited(env, [badA, badO], { required: false }).catch(() => null);
        if (r.ok) await a.stub.fetch("https://do/orgs", { method: "POST", headers: { "x-secret": a.secret, "content-type": "application/json" }, body: JSON.stringify({ add: { orgId, name: r.name, role: r.role } }) });
        return Response.json(r);
      }
      if (action === "transfer-accept") {
        const r = await orgStub(orgId).fetch("https://do/transfer-accept", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accountId: a.id, decline: b?.decline === true }) });
        const txt = await r.text(); let dj: any = null; try { dj = JSON.parse(txt); } catch { /* */ }
        if (dj && dj.ok) staffAudit(dj.declined ? "transfer-decline" : "transfer-accept", {});
        return new Response(txt, { status: r.status, headers: { "content-type": "application/json" } });
      }
      // branding | revoke | setrole | transfer-initiate | transfer-apply | event-add | reset | ranger | pace-settings
      // (P5 ranger/pace-settings: the Org DO enforces runBoard / manageEvents for the live actor role.)
      const priorRole = (action === "revoke" || action === "setrole") ? await orgStub(orgId).fetch(`https://do/member?accountId=${encodeURIComponent(String(b?.accountId || ""))}`).then((x) => x.json()).then((x: any) => x?.role || null).catch(() => null) : null; // COURSE-COMP
      if (action === "ranger" && /^S[0-9A-F]{10}$/i.test(String(b?.code || b?.eventCode || "").split(":")[0])) { // [INTEL-NAV] alias -> code
        const rv: any = await (await orgStub(orgId).fetch("https://do/get", { headers: { "x-actor": a.id } })).json().catch(() => ({}));
        if (b.code) b.code = await unaliasKey(orgId, rv?.paceLinks || [], String(b.code));
        if (b.eventCode) b.eventCode = await unaliasKey(orgId, rv?.paceLinks || [], String(b.eventCode));
        const rr = await orgFwd(orgId, "/ranger", a.id, { ...b, known: await knownField(orgId, a.id, b) });
        const rd: any = await rr.json().catch(() => ({}));
        return Response.json(scrubCodes(rd, await aliasMap(orgId, rv?.paceLinks || [], rv?.events)), { status: rr.status });
      }
      const r0 = await orgFwd(orgId, "/" + action, a.id, action === "ranger" ? { ...b, known: await knownField(orgId, a.id, b) } : b);
      if (action === "pace-settings") { // P15: the club stopped accepting: every round it had also stops recording for it
        const pd: any = await r0.json().catch(() => ({ ok: false })), ended: any[] = Array.isArray(pd.ended) ? pd.ended : [];
        for (let i = 0; i < ended.length; i += 20) await Promise.all(ended.slice(i, i + 20).map((x) => paceDetach(env, x.type, String(x.code), orgId)));
        return Response.json({ ...pd, ...(pd.ok ? { ended: ended.length } : {}) }, { status: r0.status, headers: { "cache-control": "no-store" } });
      }
      if (action === "revoke" || action === "setrole" || action === "transfer-initiate" || action === "transfer-apply") { // GAP-4f
        const rc = r0.clone();
        ctx.waitUntil(rc.json().then((dj: any) => (dj && dj.ok ? adminAuthCall(env, { op: "audit", auditOp: "staff-" + action, key: "org:" + orgId, by: "acct:" + a.id, detail: { target: String(b?.accountId || b?.toAccountId || "").slice(0, 80), ...(dj.withdrawn ? { withdrawn: true } : {}), ...(action === "setrole" ? { role: String(b?.newRole || ""), was: String(priorRole || "") } : action === "revoke" ? { was: String(priorRole || "") } : {}) } }) : null), () => null));
      }
      // P12R3 — removed from the test club: every test round forgets the account and closes its sockets before this answers.
      let r = r0;
      if (orgId === SANDBOX_ORG_ID && action === "revoke" && typeof b?.accountId === "string" && b.accountId) {
        const txt0 = await r0.text(); let d0: any = null; try { d0 = JSON.parse(txt0); } catch { /* */ }
        const sandboxRevocation = d0 && d0.ok ? await sandboxRevokePush(env, b.accountId) : null;
        r = new Response(d0 && d0.ok ? JSON.stringify({ ...d0, sandboxRevocation }) : txt0, { status: r0.status, headers: { "content-type": "application/json" } });
      }
      // FACSEC8 — a staff member revoked, or demoted below event management: the Org DO has already bumped their
      // generation in the same write as the membership change, so every club-event grant they held is refused from
      // this instant (each use re-verifies). The per-event clean-up (drop grants, close their open Cup sockets) is a
      // durable intent; run it once now and report its HONEST status ("complete" only when every event acknowledged).
      if (can(priorRole, "manageEvents") && (action === "revoke" || (action === "setrole" && !can(b?.newRole, "manageEvents")))) {
        const txt = await r.text(); let d: any = null; try { d = JSON.parse(txt); } catch { /* */ }
        if (!d || !d.ok) return new Response(txt, { status: r.status, headers: { "content-type": "application/json" } });
        let st: any = null;
        try { st = await (await orgStub(orgId).fetch("https://do/staff-rev-run", { method: "POST" })).json(); } catch { /* the alarm retries */ }
        const revocation = st && st.ok ? { adminAccess: "revoked", cleanup: st.status, pending: st.pending || [] } : { adminAccess: "revoked", cleanup: "pending", pending: [], retry: "automatic" };
        return Response.json({ ...d, revocation }, { status: r.status });
      }
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
    }

    // ---- Leagues (P4: seasons, weekly events, roster/flights/subs, standings) ----
    // Permissions are enforced by the League DO itself (admin secret / member token headers are forwarded as-is).
    if (path === "/api/league/create" && request.method === "POST") {
      const rl = await rateLimited(env, [{ key: "league-create:ip:" + clientIp(request), windowMs: 3600000, max: 30 }]);
      if (rl.limited) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
      // P10-A: leagues require a registered GS2 account (owner decision). Enforced here, not only in the UI.
      const ca = await accountAuth(env, request);
      if (!ca) return Response.json({ ok: false, error: "account-required", message: "Sign in to your GS2 account to create a league." }, { status: 401, headers: { "cache-control": "no-store" } });
      if (!(await entitled(env, "acct:" + ca.id, "league.personal")).granted) return notEntitled("league.personal"); // P12 final (H)
      const b = await request.json<any>().catch(() => ({}));
      let code = genCode(5); const adminSecret = genCode(16);
      // [COMMISH] the signed-in creator is the league's lead commissioner account from the start.
      const commish = { acct: ca.id, name: String(b.creatorName || "").slice(0, 40) };
      for (let i = 0; ; i++) { // P15-E: a used or deleted code is never handed out again
        const r: any = await env.LEAGUE.get(env.LEAGUE.idFromName(code)).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: String(b.name || "League"), code, adminSecret, env: "prod", tz: String(b.tz || "").slice(0, 64), commish }) }).then((x) => x.json()).catch(() => null); // public path: never a test league
        if (r?.ok && !r.taken) break;
        if (i === 3) return Response.json({ ok: false, error: "busy", message: "Couldn't create the league. Try again in a moment." }, { status: 503 });
        code = genCode(5);
      }
      return Response.json({ ok: true, code, adminSecret, commissioner: !!commish });
    }
    const lm = path.match(/^\/api\/league\/([A-Za-z0-9]+)\/(join|submit|standings|info|state|admin|claim-info|confirm|link|readiness|commish|start)$/); // LGDASH9: + start
    if (lm) {
      const stub = env.LEAGUE.get(env.LEAGUE.idFromName(lm[1].toUpperCase()));
      const action = lm[2];
      // [COMMISH] league commissioners are ACCOUNTS: the caller's account is verified on every request (so a revoked
      // commissioner loses rights on the very next request) and forwarded as x-league-acct. A client-sent
      // x-league-acct is never forwarded.
      const lAcct = request.headers.get("x-account-id") && action !== "info" ? await accountAuth(env, request) : null;
      const fwdHeaders = { "content-type": "application/json", "x-league-admin": request.headers.get("x-league-admin") || "", "x-league-token": request.headers.get("x-league-token") || "", "x-league-client": request.headers.get("x-league-client") || "", "x-league-acct": lAcct?.id || "", "x-gs-ctx": ((c) => (c === "golfer" || c === "mgmt" ? c : ""))(request.headers.get("x-gs-ctx")) }; // CTX9 context
      if (action === "commish" && request.method === "POST") {
        if (!lAcct) return Response.json({ ok: false, error: "account-required", message: "Sign in to your GS2 account to do that." }, { status: 401, headers: { "cache-control": "no-store" } });
        const b = await request.json<any>().catch(() => ({}));
        return pass0(await stub.fetch("https://do/commish", { method: "POST", headers: fwdHeaders, body: staffForward(b, ["action", "name", "invite", "cid", "memberId"], {}) }));
      }
      // Round identity proof (B/C): the caller's declared round player is verified against the round's OWN credentials
      // by GolfRound's internal /league-verify — the per-player key minted for that player, the round's host token, or
      // (managed outings) the caller's VERIFIED account owning that player's slot. Only booleans come back, plus the
      // round's unresolved authoritative score conflicts (E). Never trusts a client-supplied proof.
      const verifyRound = async (roundCode: string, pid: string | null, b: any, acctId: string | null): Promise<{ ok: boolean; proof: any; conflicts: any[]; devicePending: any[]; devices?: any[] }> => {
        try {
          const r = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(roundCode)).fetch("https://do/league-verify", { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ pid: pid || "", sk: String(b.playerKey || "").slice(0, 80), token: String(b.roundToken || "").slice(0, 80), acct: acctId || "", dev: String(b.dev || "").slice(0, 80) }) });
          if (!r.ok) return { ok: false, proof: null, conflicts: [], devicePending: [] };
          const v: any = await r.json();
          const proof = !pid ? null : v?.player ? { playerId: pid, method: "player-key" } : v?.account ? { playerId: pid, method: "account", accountId: acctId } : v?.host ? { playerId: pid, method: "round-host" } : null;
          // WS-LG: other phones' unsynced-score reports travel with the authoritative card (never from the client).
          return { ok: true, proof, conflicts: Array.isArray(v?.conflicts) ? v.conflicts.slice(0, 50) : [], devicePending: Array.isArray(v?.devicePending) ? v.devicePending.slice(0, 200) : [],
            devices: Array.isArray(v?.devices) ? v.devices.slice(0, 64) : [] }; // LGCID: every expected phone's status
        } catch { return { ok: false, proof: null, conflicts: [], devicePending: [] }; }
      };
      const pass = pass0;
      // LGDASH9 — Start My Round: League DO checks + reserves, the shared createRound makes the ordinary round, DO commits.
      if (action === "start" && request.method === "POST") return handleLeagueStart(request, env, ctx, stub, fwdHeaders, { createRound, courseGate: competitionCourseGate, sandboxGate,
        catalogGet: async (id) => { if (!/^c_[A-Za-z0-9_-]+$/.test(id)) return null; const r = await catalog(env).fetch(`https://do/get?id=${encodeURIComponent(id)}`); return r.ok ? r.json() : null; } });
      if ((action === "standings" || action === "info" || action === "state") && request.method === "GET") {
        return pass(await stub.fetch(`https://do/${action}`, { headers: fwdHeaders }));
      }
      if (action === "join" && request.method === "POST") {
        const rl = await rateLimited(env, [{ key: "league-join:ip:" + clientIp(request), windowMs: 600000, max: 40 }]);
        if (rl.limited) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
        const b = await request.json<any>().catch(() => ({}));
        const acct = await accountAuth(env, request); // an account id is trusted ONLY when its secret verifies
        // P10-A2: joining a league (by code or invite link) needs a GS2 account. Existing members keep their spots;
        // commissioners can still add golfers to the roster (no self-service).
        if (!acct) return Response.json({ ok: false, error: "account-required", message: "Sign in to your GS2 account to join this league." }, { status: 401, headers: { "cache-control": "no-store" } });
        return pass(await stub.fetch("https://do/join", { method: "POST", headers: fwdHeaders, body: JSON.stringify({ name: b.name, hcp: b.hcp, claim: b.claim ? String(b.claim).slice(0, 40) : null, accountId: acct?.id || null, attachOnly: b.attachOnly === true, look: b.look === true, leave: b.leave === true }) }));
      }
      // Admin-issued claim credential lookup (league name + the position it opens). Shares the join rate limit so
      // claim codes can't be enumerated.
      if (action === "claim-info" && request.method === "POST") {
        const rl = await rateLimited(env, [{ key: "league-join:ip:" + clientIp(request), windowMs: 600000, max: 40 }]);
        if (rl.limited) return Response.json({ ok: false, error: "rate_limited" }, { status: 429 });
        const b = await request.json<any>().catch(() => ({}));
        return pass(await stub.fetch("https://do/claim-info", { method: "POST", headers: fwdHeaders, body: JSON.stringify({ claim: String(b.claim || "").slice(0, 40) }) }));
      }
      // Associate the caller's VERIFIED account with the position their member token already owns.
      if (action === "link" && request.method === "POST") {
        const acct = await accountAuth(env, request);
        if (!acct) return Response.json({ ok: false, error: "account_required" }, { status: 401 });
        return pass(await stub.fetch("https://do/link", { method: "POST", headers: fwdHeaders, body: JSON.stringify({ accountId: acct.id }) }));
      }
      if (action === "confirm" && request.method === "POST") {
        // C: the body is REBUILT here — a client-supplied `proof` is never forwarded. When the member accepts a card,
        // the Worker verifies their round credential for that card's round player (sent as roundCode + playerId +
        // playerKey, or their signed-in account) and attaches the verified proof for the League DO to check.
        const b = await request.json<any>().catch(() => ({}));
        let proof: any = null;
        const rc = String(b.roundCode || "").toUpperCase(), pid = b.playerId ? String(b.playerId).slice(0, 40) : "";
        if (b.accept !== false && /^[A-Z0-9]{3,12}$/.test(rc) && pid) {
          const acct = await accountAuth(env, request);
          const v = await verifyRound(rc, pid, b, acct?.id || null);
          if (v.proof) proof = { ...v.proof, roundCode: rc };
        }
        return pass(await stub.fetch("https://do/confirm", { method: "POST", headers: fwdHeaders,
          body: JSON.stringify({ eventId: b.eventId ? String(b.eventId) : "", accept: b.accept !== false, ifRev: b.ifRev ?? null, idem: b.idem ? String(b.idem).slice(0, 64) : null, proof }) }));
      }
      if (action === "admin" && request.method === "POST") {
        return pass(await stub.fetch("https://do/admin", { method: "POST", headers: fwdHeaders, body: await request.text() }));
      }
      // LGCID — readiness preview (files nothing): the round's authoritative card + every expected phone's sync status.
      if (action === "readiness" && request.method === "POST") {
        const b = await request.json<any>().catch(() => ({}));
        const roundCode = String(b.roundCode || "").toUpperCase();
        if (!/^[A-Z0-9]{3,12}$/.test(roundCode)) return Response.json({ ok: false, error: "no_round", message: "That round could not be found." }, { status: 400 });
        const rr = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(roundCode)).fetch("https://do/state");
        const roundState = rr.ok ? await rr.json<any>().catch(() => null) : null;
        if (!roundState || !roundState.players) return Response.json({ ok: false, error: "no_round", message: "That round could not be found." }, { status: 404 });
        const v = await verifyRound(roundCode, null, b, null);
        if (!v.ok) return Response.json({ ok: false, error: "round_unavailable", message: "Couldn't check that round right now. Try again in a moment." }, { status: 503 });
        return pass(await stub.fetch("https://do/readiness", { method: "POST", headers: fwdHeaders, body: JSON.stringify({ roundState: { ...roundState, code: roundCode, conflicts: v.conflicts, devicePending: v.devicePending, devices: v.devices || [] } }) }));
      }
      if (action === "submit" && request.method === "POST") {
        // Results are computed from the round's AUTHORITATIVE state (its GolfRound DO) — never from client totals.
        const b = await request.json<any>().catch(() => ({}));
        const roundCode = String(b.roundCode || "").toUpperCase();
        if (!/^[A-Z0-9]{3,12}$/.test(roundCode)) return Response.json({ ok: false, error: "no_round", message: "That round could not be found." }, { status: 400 });
        const rr = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(roundCode)).fetch("https://do/state");
        if (rr.status === 410) return Response.json({ ok: false, error: "retired", message: "That round has been retired." }, { status: 410 });
        const roundState = rr.ok ? await rr.json<any>().catch(() => null) : null;
        if (!roundState || !roundState.players) return Response.json({ ok: false, error: "no_round", message: "That round could not be found." }, { status: 404 });
        // A tournament's round is that tournament's card. It is never filed as a league week as well (the round
        // screen no longer offers it either); a round started from a league week carries lgStart and is unaffected.
        if (roundState.tournament && !roundState.lgStart) return Response.json({ ok: false, error: "competition_round", message: "This round belongs to a tournament, so its card can't be filed as a league week." }, { status: 409 });
        const asPlayerId = b.asPlayerId ? String(b.asPlayerId).slice(0, 40) : null;
        const acct = asPlayerId ? await accountAuth(env, request) : null;
        const v = await verifyRound(roundCode, asPlayerId, b, acct?.id || null);
        // E: unresolved score conflicts come ONLY from the round's authoritative record; if it can't be read the
        // submission is refused (fail closed) rather than filed unchecked.
        if (!v.ok) return Response.json({ ok: false, error: "round_unavailable", message: "Couldn't check that round right now. Try again in a moment." }, { status: 503 });
        const proof = v.proof;
        const sr = await stub.fetch("https://do/submit-round", { method: "POST", headers: fwdHeaders,
          body: JSON.stringify({ roundCode, roundState: { ...roundState, code: roundCode, conflicts: v.conflicts, devicePending: v.devicePending, devices: v.devices || [] }, localDate: String(b.localDate || "").slice(0, 10), eventId: b.eventId ? String(b.eventId) : null,
            asPlayerId, proof, assign: b.assign && typeof b.assign === "object" ? b.assign : null, replace: b.replace ?? null, override: Array.isArray(b.override) ? b.override : null,
            reason: b.reason ? String(b.reason).slice(0, 200) : null, ifRev: b.ifRev ?? null, idem: b.idem ? String(b.idem).slice(0, 64) : null }) });
        // [F2 pace-attach] a round its host shared with a club is labelled a league round once the league
        // accepted it (verified submission). No-op for rounds that are not shared.
        if (sr.ok) ctx.waitUntil(env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(roundCode)).fetch("https://do/pace-tag-league", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ league: lm[1].toUpperCase() }) }).catch(() => null) as any);
        return pass(sr);
      }
    }

    // ---- Weather at the course, shared by everyone on it (worker/weather.ts): a real station reading, else an estimate ----
    if (path === "/api/weather" && request.method === "GET") {
      const lat = parseFloat(url.searchParams.get("lat") || ""), lng = parseFloat(url.searchParams.get("lng") || "");
      if (!isFinite(lat) || !isFinite(lng)) return Response.json({ ok: false });
      const over = await provOver(env, request); // GAP-4f
      const w = await courseWeather(wxDeps(env, ctx, request), lat, lng, over);
      return Response.json(!w.ok && over ? { ok: false, throttled: true } : w, { headers: { "cache-control": "no-store" } });
    }

    // The course as it is today, by itself: a golfer's open round asks again now and then (lib/courseToday), without loading the map again.
    if (path === "/api/course-today" && request.method === "GET") {
      const t = await mapIdentFor(env, NaN, NaN, url.searchParams.get("cid"), url.searchParams.get("layout")); if (!t || (t.sandbox && !(await sandboxEligible(env, request)))) return Response.json({ ok: false }, { headers: { "cache-control": "no-store" } });
      return Response.json({ ok: true, today: t.today || null }, { headers: { "cache-control": "no-store" } });
    }

    // ---- Hole maps from OpenStreetMap (vector diagrams + distances) ----
    if (path === "/api/holemap" && request.method === "GET") {
      const lat = parseFloat(url.searchParams.get("lat") || "");
      const lng = parseFloat(url.searchParams.get("lng") || "");
      const wantHoles = parseInt(url.searchParams.get("holes") || "0") || 0;
      if (!isFinite(lat) || !isFinite(lng)) return Response.json({ available: false, error: "no-location" });
      // A saved map (hand-mapped, or a persisted OSM success) wins — instant and reliable,
      // no Overpass round-trip. Falls through to the live OSM fetch when there isn't one.
      const gCourse = url.searchParams.get("course");
      const gIdent = await mapIdentFor(env, lat, lng, url.searchParams.get("cid"), url.searchParams.get("layout"), gCourse); // WS-CID
      // P12R §3 / P12R3 — the test course's map: testers only. When the catalog gave no identity, a request that names the test course or its ground is treated as the test course.
      if ((gIdent ? (gIdent as IdentAt).sandbox : looksSandbox({ courseName: gCourse, lat, lng })) && !(await sandboxEligible(env, request))) return Response.json({ available: false }, { headers: { "cache-control": "private, no-store" } });
      // P12 round 3 — one path (./sharedMap): the saved map and its integrity verdict come from the catalog, a live
      // build is banked only after the catalog itself validates it, and nothing from this request reaches a shared map.
      const L = await loadCourseMap(mapDeps(env, ctx, { over: await provOver(env, request), count: () => provCount(env, ctx, request) }), { lat, lng, wantHoles, course: gCourse, ident: gIdent, layoutHint: url.searchParams.get("layout") });
      const map: any = L.map, prov = L.prov;
      mcObserve(env, ctx, gIdent, L, "golfer"); // P12R3 — Mapping Center (after the response; catalog identities only)
      const gDay = gIdent && (gIdent as IdentAt).today; if (!map) return Response.json({ available: false, ...(gDay ? { today: gDay } : {}) });
      if (gDay) map.today = gDay; else delete map.today;
      stampAssoc(map, L.card, L.verified, { authCard: !!L.card, integ: L.integ, cardRev: L.cardRev, idKey: L.idKey || osmIdKey(url.searchParams.get("cid"), gIdent, gCourse, lat, lng), banked: L.source !== "live" || L.banked }); if (map.guidance === "withheld") mapMetric(env, ctx, null, "map_withheld");
      if (L.scope) map.scope = L.scope; else delete map.scope;
      if (gIdent) { map.cid = gIdent.cid; map.layout = gIdent.layout; } else { delete map.cid; delete map.layout; }
      normalizeHoleMap(map, prov);
      map.coverage = coverageReport(map);
      if (gIdent && (gIdent as IdentAt).sandbox) { map.private = true; return Response.json(enforceHolds(map, url.searchParams.get("hv") === "1"), { headers: { "cache-control": "private, no-store" } }); } // P12R3: testers only, never kept on a device or a cache
      return Response.json(enforceHolds(map, url.searchParams.get("hv") === "1"));
    }

    // Same as GET, but carries the course scorecard so unlabeled OSM holes can be numbered from it.
    if (path === "/api/holemap" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const lat = parseFloat(b.lat), lng = parseFloat(b.lng);
      const wantHoles = parseInt(b.holes) || 0;
      const card = Array.isArray(b.card) ? b.card : [];
      if (!isFinite(lat) || !isFinite(lng)) return Response.json({ available: false, error: "no-location" });
      // WS-G: `course` (sent by current clients) scopes the saved map to this course; absent = legacy key.
      const pCourse = typeof b.course === "string" ? b.course : null;
      const pIdent = await mapIdentFor(env, lat, lng, b.courseId, b.layout, pCourse); // WS-CID — immutable course/layout key
      if ((pIdent ? (pIdent as IdentAt).sandbox : looksSandbox({ courseName: pCourse, lat, lng })) && !(await sandboxEligible(env, request))) return Response.json({ available: false }, { headers: { "cache-control": "private, no-store" } }); // P12R §3 / P12R3
      // P12 §2: the catalog card when the course is a catalog course, else the card the client sent (par required).
      const sent: CardHole[] = card.filter((c: any) => Number.isInteger(Number(c?.num)) && Number.isInteger(Number(c?.par))).map((c: any) => ({ num: Number(c.num), par: Number(c.par), yards: Number(c.yards) > 0 ? Number(c.yards) : null }));
      // P12 round 3 — one path (./sharedMap). Only the CATALOG's authoritative card may steer which course is chosen,
      // discard a saved map, number holes for everyone or decide what is banked. A card sent by the client judges and
      // numbers a private copy of this one response: it withholds, it never banks and never makes a map "plausible".
      const L = await loadCourseMap(mapDeps(env, ctx, { over: await provOver(env, request), count: () => provCount(env, ctx, request) }), { lat, lng, wantHoles, course: pCourse, ident: pIdent, layoutHint: typeof b.layout === "string" ? b.layout : null });
      mcObserve(env, ctx, pIdent, L, "golfer"); // P12R3 — Mapping Center: judged on the catalog's map and card only (never the client's card)
      let map: any = L.map; const pVerified = L.verified, mk = { scope: L.scope };
      // P12R3 (review) — the client's card is ONE selected tee: its yardage is a floor for the mapped length (see selectedTeeRows)
      // WCA — also for a selection of nines: without a validated layout map nothing is shown on the catalog's word, and the
      // golfer's own card (the composed layout, numbered as played) can only positively validate it for this golfer.
      const pCard = L.card || (sent.length >= 3 ? selectedTeeRows(sent) : null);
      if (map && map.available && !L.card && card.length && Array.isArray(map.holes) && map.holes.some((h: any) => !Number.isFinite(h.ref))) { map = JSON.parse(JSON.stringify(map)); numberHolesFromCard(map, card); }
      if (map && mk.scope) map.scope = mk.scope;
      if (map) { if (pIdent) { map.cid = pIdent.cid; map.layout = pIdent.layout; } else { delete map.cid; delete map.layout; } }
      if (map && pIdent && (pIdent as IdentAt).sandbox) map.private = true; // P12R3: the app does not keep the test course's map on the device
      if (map) { normalizeHoleMap(map, L.prov /* RV2: the saved map's own provenance, as the GET path reports it (a map drawn in GS2 was served as "osm") */); map.coverage = coverageReport(map); stampAssoc(map, pCard, pVerified, { authCard: !!L.card, integ: L.integ, cardRev: L.cardRev, idKey: L.idKey || osmIdKey(b.courseId, pIdent, pCourse, lat, lng), banked: L.source !== "live" || L.banked }); if (map.guidance === "withheld") mapMetric(env, ctx, null, "map_withheld"); map = enforceHolds(map, b.hv === 1 || b.hv === "1"); }
      const pDay = pIdent && (pIdent as IdentAt).today; if (map) { if (pDay) map.today = pDay; else delete map.today; }
      return Response.json(map || { available: false, ...(pDay ? { today: pDay } : {}) });
    }

    // Progressive assisted mapping: a golfer contributes one hole's green center (and optional tee),
    // by tapping the satellite image or capturing GPS. Banked crowd-sourced, saved for everyone.
    if (path === "/api/savehole" && request.method === "POST") {
      const b = await request.json<any>().catch(() => ({}));
      const lat = parseFloat(b.lat), lng = parseFloat(b.lng);
      const holeNum = parseInt(b.holeNum);
      if (!isFinite(lat) || !isFinite(lng) || !Number.isFinite(holeNum) || holeNum < 1 || holeNum > 36)
        return Response.json({ ok: false, reason: "bad-input" });
      // Sandbox isolation: if this capture comes from a round, never let a TEST round contribute to the
      // SHARED crowd-mapped geometry (which also feeds AutoMapper). The env is read from the round's
      // authoritative state, not trusted from the client.
      if (b.code) {
        try {
          const rs: any = await (await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(String(b.code).toUpperCase())).fetch("https://do/")).json(); // (a test-course round answers 403 with env "test")
          if (rs && rs.env === "test") return Response.json({ ok: false, reason: "sandbox" });
        } catch { /* if the round can't be read, fall through — a bare coordinate capture is prod */ }
      }
      // Each endpoint is optional and independent; at least one confirmed endpoint is required. Only
      // confirmed endpoints are ever sent here — placeholder pins the golfer never touched are not.
      const parseEnd = (e: any) => (e && e.lat != null && e.lng != null && e.lat !== "" && e.lng !== "" && isFinite(+e.lat) && isFinite(+e.lng))
        ? { coord: [Number(e.lat), Number(e.lng)], src: String(e.src || "tap"), acc: Number(e.acc) } : null;
      const green = parseEnd(b.green), tee = parseEnd(b.tee);
      if (!green && !tee) return Response.json({ ok: false, reason: "bad-input" });
      // P12R3 — a position that cannot exist (out of range, or the 0,0 default) is refused before anything else.
      if (!validCoord([lat, lng]) || [green, tee].some((e) => e && !validCoord(e.coord))) return Response.json({ ok: false, reason: "bad-coordinate" });
      // GPS accuracy gate — a sloppy fix (worse than 15 m) is rejected per endpoint rather than banked.
      for (const e of [green, tee]) if (e && e.src === "gps" && Number(e.acc) > 15)
        return Response.json({ ok: false, reason: "low-accuracy", acc: Number(e.acc) });
      // When both endpoints are given, the straight-line separation must be plausible for a golf hole
      // (~22–1090 yds). This rejects a mis-tap without rejecting legitimate short or long holes.
      if (green && tee) {
        const mPerLat = 110540, mPerLng = 111320 * Math.cos((green.coord[0] * Math.PI) / 180);
        const sepM = Math.hypot((tee.coord[0] - green.coord[0]) * mPerLat, (tee.coord[1] - green.coord[1]) * mPerLng);
        if (sepM < 20 || sepM > 1000) return Response.json({ ok: false, reason: "bad-separation" });
      }
      // WS-G: current clients send `mapCourse` → the course-scoped key (legacy map adopted first); else legacy.
      const sIdent = await mapIdentFor(env, lat, lng, b.courseId, b.layout, typeof b.mapCourse === "string" ? b.mapCourse : null); // WS-CID
      // P12R3 — nothing is filed against the test course (by id, alias, name or its ground), from a round or not.
      if (sIdent ? (sIdent as IdentAt).sandbox : looksSandbox({ courseName: b.mapCourse, lat, lng })) return Response.json({ ok: false, reason: "sandbox" });
      const smk = keysForRequest(sIdent, lat, lng, typeof b.mapCourse === "string" ? b.mapCourse : null, parseInt(b.holes) || 0); // canonical when the catalog knows the course
      // A tap on imagery ~0.7; a GPS fix scales with accuracy (≤5 m → ~0.79, 15 m → ~0.66).
      const confOf = (e: any) => e ? (e.src === "gps" ? Math.max(0.6, 0.85 - (Number(e.acc) || 10) * 0.013) : 0.7) : 0.7;
      const hole = buildCrowdHole(holeNum, b.par != null ? Number(b.par) : null, green ? green.coord : null, tee ? tee.coord : null);
      // An administrator's own pin (platform key) is applied to the shared map directly, as before.
      const sAdm = request.headers.get("x-admin-key") || request.headers.get("x-admin-session") ? await adminPrincipal(env, request) : null; // P12R3: same gate as /api/admin/*
      if (sAdm && !("deny" in sAdm)) {
        const r = await catalog(env).fetch("https://do/savehole", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ coordkey: smk.key, ...smk.body, holeNum, hole, hasTee: !!tee, hasGreen: !!green, teeConf: confOf(tee), greenConf: confOf(green), provenance: "crowd", courseName: b.courseName || "crowd", by: sAdm.actor, reason: typeof b.reason === "string" ? b.reason : "administrator pin", evidence: typeof b.evidence === "string" ? b.evidence : "", geoOverride: typeof b.geoOverride === "string" ? b.geoOverride : "", ...(b.baseVersion != null ? { baseVersion: b.baseVersion } : {}) }),
        });
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
      }
      // P12R §1 — a golfer's pin never changes the shared map. It is kept on that golfer's device (the response carries
      // the built hole) and filed as a suggestion an administrator can accept into the course's map.
      // P12R3 — abuse controls. Requests are rate-limited per account and per network address (guests: a tighter
      // per-address budget); the catalog then bounds the queue per reporter, per course and overall, and merges
      // near-identical pins. A pin that is not filed for either reason is still returned for the golfer's own device.
      const who = await accountAuth(env, request).catch(() => null);
      const pip = clientIp(request), src = who ? `acct:${who.id}` : await guestTag(pip, String(env.ADMIN_KEY || "gs2"));
      const rl = await rateLimited(env, [
        ...(who ? PIN_RATES.account.map((x, i) => ({ key: `pin:acct${i}:${who.id}`, ...x })) : []),
        ...(who ? PIN_RATES.ip : PIN_RATES.guestIp).map((x, i) => ({ key: `pin:${who ? "ip" : "gip"}${i}:${pip}`, ...x })),
      ], { required: false });
      if (rl.limited) return Response.json({ ok: true, pending: false, filed: false, reason: "rate-limited", retryAfterMs: rl.retryAfterMs, hole: { ...hole, ref: holeNum } });
      const seen = b.seen && typeof b.seen === "object" ? { cardRev: typeof b.seen.cardRev === "string" ? b.seen.cardRev.slice(0, 40) : null, geoSig: typeof b.seen.geoSig === "string" ? b.seen.geoSig.slice(0, 40) : null } : null;
      const r = await catalog(env).fetch("https://do/suggesthole", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ coordkey: smk.key, holeNum, hole, hasTee: !!tee, hasGreen: !!green, teeConf: confOf(tee), greenConf: confOf(green), courseName: b.mapCourse || b.courseName || "crowd", by: who ? `acct:${who.id}` : "guest", src, at: [lat, lng], seen }),
      });
      return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
    }

    // Save a Course Mapper export as a course's permanent hole map (admin only).
    if (path === "/api/coursemap" && request.method === "POST") {
      const cAdm = await adminPrincipal(env, request); if ("deny" in cAdm) return new Response("Unauthorized", { status: cAdm.deny }); // P12R3: same gate as /api/admin/*
      const exp = await request.json<any>().catch(() => null);
      const lat = Number(exp && exp.lat), lng = Number(exp && exp.lng);
      if (!exp || !isFinite(lat) || !isFinite(lng)) return Response.json({ ok: false, error: "bad-input" });
      // WS-G: saved under the course-scoped key; the legacy key is written only if no map is there yet (never
      // over another course's map at a shared coordinate).
      const cIdent = await mapIdentFor(env, lat, lng, exp.courseId, exp.layout, exp.course || null); // WS-CID — optional catalog id in the export
      // P12 round 3 — an administrative save: audited (who, why), and under a catalog identity keyed canonically. It
      // is an unverified hand-drawn map: every read still judges it against the authoritative scorecard.
      // Sandbox isolation: the test course's map is written only by its own reset route (by id, name or its ground).
      if (cIdent ? cIdent.sandbox : looksSandbox({ courseName: exp.course, lat, lng })) return Response.json({ ok: false, error: "sandbox" });
      const map = mapperToHoleMap(exp);
      if (!map.available) return Response.json({ ok: false, error: "no-holes-mapped" });
      const cmk = keysForRequest(cIdent, lat, lng, exp.course || null, map.holes.length);
      const cby = cAdm.actor, creason = typeof exp.reason === "string" && exp.reason.trim() ? exp.reason.trim().slice(0, 200) : "Course Mapper export";
      const cSave = await catalog(env).fetch("https://do/savemap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coordkey: cmk.key, name: (cIdent && cIdent.name) || exp.course || "", map, ...cmk.body, admin: true, by: cby, reason: creason, geoOverride: typeof exp.geoOverride === "string" ? exp.geoOverride : "" }) });
      // P12R3 (acceptance) — a map drawn far from the course's stored location is refused unless overridden with a reason.
      if (cSave.status === 409) return new Response(await cSave.text(), { status: 409, headers: { "content-type": "application/json" } });
      // P13 — say what really happened: a save the catalog refused used to be answered "saved".
      const cRes: any = await cSave.json().catch(() => null);
      if (!cRes || cRes.ok !== true) return Response.json({ ok: false, error: cRes?.skipped === "lower-confidence" ? "this course has a verified map; change it in Course Data Admin" : cRes?.error || cRes?.skipped || "save-failed" }, { status: 409 });
      if (!cIdent && cmk.key !== cmk.legacy) await catalog(env).fetch("https://do/savemap", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ coordkey: cmk.legacy, name: exp.course || "", map, ifAbsent: true, admin: true, by: cby, reason: creason }) }).catch(() => {});
      return Response.json({ ok: true, holes: map.holes.length });
    }

    // ---- P12E: correct the course / tee of an everyday round after it was played (worker/GolfRound.ts cardCorrect).
    // The round object decides everything: competition rounds are refused, the caller must hold the round's
    // coordinator token or be the verified account that started it, the card is validated, the change is audited and
    // the as-played card is kept. The account header is verified HERE; the object never trusts a client account id.
    const ccm = path.match(/^\/api\/round\/([A-Za-z0-9]+)\/card-correction$/);
    if (ccm && (request.method === "POST" || request.method === "GET")) {
      const a = await accountAuth(env, request);
      const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(ccm[1].toUpperCase()));
      const tok = request.method === "GET" ? (request.headers.get("x-round-token") || "") : "";
      const ask = (method: string, t: string, body?: string) => stub.fetch("https://do/card-correct", { method, headers: { "content-type": "application/json", ...(a ? { "x-account": a.id } : {}), ...(t ? { "x-round-token": t } : {}) }, body });
      const relay = (r: Response) => new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      const text = request.method === "POST" ? await request.text() : ""; let b: any = null; if (text) { try { b = JSON.parse(text); } catch { b = null; } }
      if (request.method === "POST" && !(b && b.refresh === true)) return relay(await ask("POST", "", text));
      // P13 — the course's scorecard was corrected after this round was played: say what differs, and let the golfer put
      // the corrected card on their own round. Never done by itself; the strokes are not touched; the card as played is
      // kept. The corrected card is read from the catalog HERE, never taken from the request.
      const v = await ask("GET", request.method === "GET" ? tok : String(b?.token || "")); if (!v.ok) return relay(v);
      const view: any = await v.json(); const nx = await newerCard(env, view);
      if (request.method === "GET") return Response.json({ ...view, newer: nx ? { changes: nx.changes, tee: view.current.teeName } : null }, { headers: { "cache-control": "no-store" } });
      if (!nx) return Response.json({ ok: true, unchanged: true, ...view }, { headers: { "cache-control": "no-store" } });
      return relay(await ask("POST", "", JSON.stringify({ token: b.token, refresh: true, card: nx.card, reason: "The course's scorecard was corrected" })));
    }

    // ---- Sponsor logos for a round (read public, set by admin token) ----
    const spm = path.match(/^\/api\/round\/([A-Za-z0-9]+)\/sponsors$/);
    if (spm) {
      const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(spm[1].toUpperCase()));
      if (request.method === "GET") { const r = await stub.fetch("https://do/getsponsors"); return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } }); }
      if (request.method === "POST") {
        // Workstream G — bounded before it is read: the branding record must fit in the round's storage.
        if (Number(request.headers.get("content-length") || 0) > 2_200_000) return Response.json({ ok: false, error: "too-large", detail: "request" }, { status: 413 });
        const spBody = await request.text();
        if (spBody.length > 2_200_000) return Response.json({ ok: false, error: "too-large", detail: "request" }, { status: 413 });
        const r = await stub.fetch("https://do/setsponsors", { method: "POST", headers: { "content-type": "application/json" }, body: spBody }); return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } }); }
    }

    // ---- Ryder Cup event ----
    if (path === "/api/cup/create" && request.method === "POST") {
      // P10-A: Ryder Cups require a registered GS2 account (owner decision). Enforced here, not only in the UI.
      const ca = await accountAuth(env, request);
      if (!ca) return Response.json({ ok: false, error: "account-required", message: "Sign in to your GS2 account to create a Ryder Cup." }, { status: 401, headers: { "cache-control": "no-store" } });
      if (await softLimited(env, [{ key: "cup-create:acct:" + ca.id, windowMs: 3600000, max: 20 }])) return RL_TOO_MANY("Ryder Cups were created"); // GAP-4f: 20 an hour per account, fail open
      const cfg = await request.json<any>().catch(() => ({}));
      let code = genCode();
      const adminToken = genCode(20);
      // [COMMISH] the signed-in creator becomes the lead commissioner ACCOUNT; `adminToken` is that account's own
      // commissioner credential. (Legacy signed-out Cups created before P10 keep their shared token.)
      const commish = { acct: ca.id, name: String(cfg?.creatorName || "").slice(0, 40) };
      for (let i = 0; ; i++) { // P15-E: a used or deleted code is never handed out again
        const r: any = await env.CUP_EVENT.get(env.CUP_EVENT.idFromName(code)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...cfg, code, adminToken, commish, owner: null, env: "prod" }) }).then((x) => x.json()).catch(() => null);
        if (r?.ok && !r.taken) break;
        if (i === 3) return Response.json({ ok: false, error: "busy", message: "Couldn't create the Ryder Cup. Try again in a moment." }, { status: 503 });
        code = genCode();
      } // trusted fields last; COURSE-COMP: a public Cup is always golfer-organized
      return Response.json({ code, adminToken, commissioner: !!commish });
    }
    // [COMMISH] commissioner management for a Cup — account-authenticated; the verified id is forwarded, never a client id.
    const cupCm = path.match(/^\/api\/cup\/([A-Za-z0-9]+)\/commish$/);
    if (cupCm && request.method === "POST") {
      const a = await accountAuth(env, request);
      if (!a) return Response.json({ ok: false, error: "account-required", message: "Sign in to your GS2 account to do that." }, { status: 401, headers: { "cache-control": "no-store" } });
      const b = await request.json<any>().catch(() => ({}));
      const stub = env.CUP_EVENT.get(env.CUP_EVENT.idFromName(cupCm[1].toUpperCase()));
      const r = await stub.fetch("https://do/commish", { method: "POST", headers: { "content-type": "application/json" }, body: staffForward(b, ["action", "name", "token", "invite", "cid", "seat"], { acctId: a.id }) });
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    // Roster security (workstream B): an ACCOUNT golfer binds/joins their Cup seat only through this
    // authenticated route. The Worker verifies x-account-id + x-account-secret, then forwards the VERIFIED
    // account id to the Cup's internal /acct handler (trusted fields last — never client-overridable).
    const cupAcct = path.match(/^\/api\/cup\/([A-Za-z0-9]+)\/account$/);
    if (cupAcct && request.method === "POST") {
      const a = await accountAuth(env, request);
      if (!a) return Response.json({ ok: false, error: "Sign in to your account to use this seat." }, { status: 401 });
      const b = await request.json<any>().catch(() => ({}));
      const stub = env.CUP_EVENT.get(env.CUP_EVENT.idFromName(cupAcct[1].toUpperCase()));
      const r = await stub.fetch("https://do/acct", { method: "POST", headers: { "content-type": "application/json" }, body: staffForward(b, ["action", "name", "hcp", "invite", "token"], { acctId: a.id }) });
      return new Response(r.body, { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    // [WS-CUPSTATS] Cup matches into personal History / Stats — the golfer's OWN played matches only. Identity is
    // proven by a verified account (x-account-id + x-account-secret) or by the golfer's seat credential (ptoken);
    // no target id is ever forwarded. TEST-GATED until the owner accepts it: enabled only when the deployment binds
    // CUP_HISTORY="on" (or the TEST_MODE harness). Production binds neither, so the route answers 404 "disabled"
    // and the client shows nothing new.
    const cupHist = path.match(/^\/api\/cup\/([A-Za-z0-9]+)\/history$/);
    if (cupHist && request.method === "POST") {
      const nostoreH = { "content-type": "application/json", "cache-control": "no-store" };
      if ((env as any).CUP_HISTORY !== "on" && (env as any).TEST_MODE !== "1") return new Response(JSON.stringify({ ok: false, error: "disabled" }), { status: 404, headers: nostoreH });
      const stub = env.CUP_EVENT.get(env.CUP_EVENT.idFromName(cupHist[1].toUpperCase()));
      let fwd: string;
      if (request.headers.get("x-account-id")) {
        const a = await accountAuth(env, request);
        if (!a) return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), { status: 401, headers: nostoreH });
        fwd = JSON.stringify({ acctId: a.id });
      } else {
        const b = await request.json<any>().catch(() => ({}));
        fwd = JSON.stringify({ ptoken: typeof b?.ptoken === "string" ? b.ptoken.slice(0, 80) : "" }); // never acctId from the client
      }
      const r = await stub.fetch("https://do/history-export", { method: "POST", headers: { "content-type": "application/json" }, body: fwd });
      return new Response(r.body, { status: r.status, headers: nostoreH });
    }
    const cupM = path.match(/^\/api\/cup\/([A-Za-z0-9]+)(?:\/connect|\/invite)?$/); // /invite: R-SHARED-2 invite-link check
    if (cupM) {
      const stub = env.CUP_EVENT.get(env.CUP_EVENT.idFromName(cupM[1].toUpperCase()));
      if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") return stub.fetch(request); // a test-club Cup's socket proves its account itself (sbxHello)
      // GAP-4a — a test-club Cup refuses the forwarded read (403 sandbox-auth, before anything is processed). If the
      // caller's own account is an eligible tester the same request is forwarded once more with the internal marker.
      const again = request.clone();
      const r1 = await stub.fetch(request);
      if (r1.status !== 403) return r1;
      const j1: any = await r1.clone().json().catch(() => null);
      if (!j1 || j1.error !== "sandbox-auth" || j1.sandbox !== true || !(await sbxAsk())) return r1;
      const h2 = new Headers(again.headers); h2.set("x-sbx-internal", "1");
      return stub.fetch(new Request(again, { headers: h2 }));
    }

    // P12R §3 — a pass for a test-course round: only for an account the server confirms as eligible right now.
    { const sm = path.match(/^\/api\/round\/([A-Za-z0-9]+)\/sandbox-pass$/);
      if (sm && request.method === "POST") {
        const who = await sandboxEligible(env, request);
        if (!who) return Response.json({ ok: false, error: "sandbox-auth" }, { status: 403, headers: { "cache-control": "no-store" } });
        const r = await env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(sm[1].toUpperCase())).fetch("https://do/sbx-mint", { method: "POST", body: JSON.stringify({ accountId: who.id }) }); // P12R3: bound to this account
        return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
      } }
    // ---- A round's live object ----
    const m = path.match(/^\/api\/round\/([A-Za-z0-9]+)(?:\/connect)?$/);
    if (m) {
      // T6 — a tournament round's plain state read applies the organizer's name setting (worker/tourT6Routes.ts)
      if (request.method === "GET" && !path.endsWith("/connect") && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return tourRoundGet(request, env, m[1].toUpperCase(), accountAuth);
      const stub = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(m[1].toUpperCase()));
      return stub.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
};

// P12 final (H) — the Worker's entry. With OPS_METRICS unset (the default) this is a plain pass-through. With
// OPS_METRICS=on each finished request is counted in memory (worker/opsHealth.ts) and the totals are written to the
// catalog at most once a minute; the response itself is returned untouched (WebSocket upgrades included).
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const run = () => withLastRole(request, env, (e) => app.fetch(request, e, ctx)); // staff permission is the last thing read
    if (!opsOn(env)) return run();
    let path = ""; try { path = new URL(request.url).pathname; } catch { /* */ }
    const send = (counts: Record<string, number>) => catalog(env).fetch("https://do/opsflush", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ counts }) });
    try {
      const res = await run();
      opsCount(path, res.status, false);
      opsFlush(send, ctx, Date.now(), path === "/api/admin/health"); // the health read itself reports up-to-date figures next time
      return res;
    } catch (e) {
      opsCount(path, 0, true); opsFlush(send, ctx, Date.now(), true);
      throw e;
    }
  },
};
