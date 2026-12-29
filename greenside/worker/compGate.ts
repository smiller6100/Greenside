/// <reference types="@cloudflare/workers-types" />
// P11 (review 3) — ONE authoritative course check for every competition path (public outings, org outings, club and
// private tournaments at creation AND at start, league starts, Ryder Cup courses). Fails CLOSED.
//
// 1. Structure: par on every hole; a stroke-index permutation whenever handicap strokes can apply.
// 2. The catalog record (by catalog id, else name + town) is the AUTHORITY, never the client's copy:
//    - a record flagged for course-data review refuses ANY card for it (an edited row no longer escapes the flag);
//    - the named tee must exist on the record, and every submitted hole must be one of that tee's holes with the same
//      par (and SI when net is possible). A missing tee or hole is refused, not skipped.
// 3. A card with no catalog record (no name, or a name the catalog doesn't know) is a CUSTOM scorecard: allowed only
//    through the explicit custom path (customCard: { reason }). A catalog id that doesn't resolve, or a name that
//    matches more than one record, is an INVALID identity and is refused — it never silently becomes custom.
//    Custom cards never write to the shared catalog (createRound) and GS2 computes no handicap differentials from
//    any round (the handicap index is golfer-entered), so a custom card can't alter authoritative or official data.
// Physical holes: every hole must be a distinct (nine, number) and the hole set must be a whole layout: 9, 18 or 27
//    holes (or 1..N within each named nine). The scoring category (men / ladies / ...) picks that tee's category
//    par/SI row when the record carries one.
// 4. If the catalog cannot be reached or answers nonsense, the event is refused ("course-check-unavailable").
// A casual round is never gated (honest raw scoring stays available). Sandbox ("test" env) events are judged on
// structure only: they never read or write the shared catalog.
import { competitionIssues } from "./cardValidate.ts";
import { printedCategories } from "../src/lib/teeCat.ts"; // tee categories
import { SANDBOX_NAME } from "./sandboxCourse.ts";

// P12R3 (review) — the synthetic test course never hosts a production competition, WHICHEVER way the card names it
// (catalog id, alias, provider mapping, name + place, or the bare name on a custom card). The refusal is decided
// before any card comparison, so a right and a wrong card get the same answer (no card oracle).
export const SANDBOX_REFUSAL: GateFail = { error: "sandbox-course", status: 422, message: `${SANDBOX_NAME} is a test course. It can only be used for test rounds and the test club's own events.` };
const nameNorm = (n: any) => String(n ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export const namesSandbox = (n: any) => typeof n === "string" && !!n && nameNorm(n) === nameNorm(SANDBOX_NAME);

/** The sandbox refusal alone (no card rules): for a production competition path that does not run the whole gate.
 *  The name, or whatever the catalog resolves the id / name + place to. Fails CLOSED when the catalog cannot answer. */
export async function sandboxGate(env: any, cfg: any): Promise<GateFail | null> {
  if (String(cfg?.env || "").toLowerCase() === "test") return null;
  if (namesSandbox(cfg?.courseName)) return { ...SANDBOX_REFUSAL };
  if (!cfg?.courseName && !cfg?.courseId) return null;
  const cat = env?.COURSE_CATALOG; let r: any = null;
  try { r = cat ? await cat.get(cat.idFromName("global")).fetch("https://do/compcheck", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courseId: cfg.courseId || null, name: cfg.courseName || "", where: cfg.courseWhere || "", teeName: null, category: null }) }).then(async (res: Response) => (res.ok ? res.json() : null)) : null; } catch { r = null; }
  if (!r || typeof r !== "object" || typeof r.found !== "boolean") return { error: "course-check-unavailable", status: 503, message: "The course database couldn't be checked just now, so the round wasn't started. Try again in a moment." };
  return r.sandbox === true ? { ...SANDBOX_REFUSAL } : null;
}

export type GateFail = { error: string; message: string; issues?: any[]; status?: number };

export async function courseGate(env: any, cfg: any, opts: { requireCourse?: boolean } = {}): Promise<GateFail | null> {
  const comp = !!cfg.outing || cfg.roundType === "league" || cfg.roundType === "tournament" || !!opts.requireCourse;
  if (!comp) return null;
  const holes: any[] = Array.isArray(cfg.course) ? cfg.course : [];
  if (!holes.length) {
    if (opts.requireCourse) return { error: "course-required", message: "Pick the course and tee before this event starts." };
    return null; // a DRAFT may have no course yet; activation calls this again with requireCourse
  }
  const f = cfg.formats && typeof cfg.formats === "object" && Object.values(cfg.formats).some(Boolean) ? cfg.formats : { net: true, gross: true };
  const netPossible = cfg.handicapMode !== "gross" && !!(f.net || f.stableford || f.chicago || f.skins || f.match || f.nassau);
  const dupes = new Set<string>(); const seen = new Set<string>();
  for (const h of holes) { const k = `${h.nine || ""}#${Number(h.num)}`; if (seen.has(k)) dupes.add(k); seen.add(k); }
  if (dupes.size || holes.some((h: any) => !Number.isInteger(Number(h.num)) || Number(h.num) < 1)) return { error: "course-holes-invalid", message: "The scorecard lists the same hole twice or a hole without a number, so it can't be used for an event." };
  const nines = new Map<string, number[]>(); for (const h of holes) { const k = String(h.nine || ""); nines.set(k, [...(nines.get(k) || []), Number(h.num)]); }
  const layoutOk = [...nines.entries()].every(([n, nums]) => { const s2 = [...nums].sort((a, b) => a - b); return n ? s2.every((x, i) => x === i + 1) || s2.every((x, i) => x === s2[0] + i) : s2.every((x, i) => x === s2[0] + i); });
  if (!layoutOk) return { error: "course-holes-invalid", message: "The scorecard skips holes, so it isn't a whole layout. Pick the course's 9 or 18 holes." };
  const issues = competitionIssues({ holes: holes.map((h: any) => ({ num: Number(h.num), nine: h.nine, par: Number(h.par) || null, si: Number(h.si) || null })) }).filter((i) => netPossible || !i.code.startsWith("si-"));
  if (issues.length) return { error: "course-incomplete", issues, message: issues.some((i) => i.code === "par-missing") ? "The scorecard is missing a par, so this event can't be scored fairly. Add it in the course setup." : "The scorecard's stroke index is missing or repeats a hole, so handicap strokes can't be given. Fix it in the course setup, or make the event gross only." };
  // The snapshot must be the named tee's own card in the event's own tee list too (unknown tee / missing hole refused).
  if (cfg.teeName && Array.isArray(cfg.tees) && cfg.tees.length) {
    const tee = cfg.tees.find((t: any) => t && t.name === cfg.teeName);
    // With a scoring category the tee's row is that category's row (par / SI the tee's card prints for it).
    const catRow = (h: any) => { const bc = cfg.teeCategory ? h?.byCat?.[String(cfg.teeCategory)] : null; return bc ? { ...h, par: Number(bc.par) || h.par, si: Number(bc.si) || h.si } : h; };
    if (cfg.teeCategory && tee && printedCategories(tee).length && !printedCategories(tee).includes(String(cfg.teeCategory))) return { error: "tee-category-unknown", message: `The ${cfg.teeName} card has no separate row for that category. Pick the tee again.` };
    const th: any[] = tee && Array.isArray(tee.holes) ? tee.holes.map(catRow) : [];
    if (!th.length) return { error: "tee-unknown", message: `The ${cfg.teeName} tee isn't on this scorecard. Pick one of its tees.` };
    const mism = holes.some((h: any) => { const t = th.find((x: any) => Number(x.num) === Number(h.num) && String(x.nine || "") === String(h.nine || "")); return !t || (Number(t.par) || 0) !== (Number(h.par) || 0) || (netPossible && (Number(t.si) || 0) !== (Number(h.si) || 0)); });
    if (mism) return { error: "tee-card-mismatch", message: `The scorecard doesn't match the ${cfg.teeName} tee's par and stroke index. Pick the tee again so its own card is used.` };
  }
  const isTest = String(cfg.env || "").toLowerCase() === "test";
  const custom = cfg.customCard && typeof cfg.customCard === "object" && String(cfg.customCard.reason || "").trim().length >= 3;
  if (isTest) return null; // sandbox: structure only, never the shared catalog
  if (namesSandbox(cfg.courseName)) return { ...SANDBOX_REFUSAL };
  if (!cfg.courseName && !cfg.courseId) {
    if (custom) { cfg.courseSource = "custom"; return null; }
    return { error: "course-identity-required", message: "Pick the course from the course search, or confirm this is your own scorecard." };
  }
  // A course on the map that nobody has scanned: its par and stroke index are not a scorecard, whoever confirms them.
  const FROM_MAP = { error: "course-card-from-map", message: "This course came from the map, without tees or yardages. Scan its scorecard before using it for an event. Everyday rounds can still use it." };
  const noYards = !holes.every((h: any) => Number(h?.yards) > 0);
  const onMap = /^osm_/.test(String(cfg.courseId || "")); if (onMap && noYards) return FROM_MAP;
  const cat = env?.COURSE_CATALOG;
  let r: any = null;
  try {
    r = cat ? await cat.get(cat.idFromName("global")).fetch("https://do/compcheck", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ courseId: onMap ? null : cfg.courseId || null, name: cfg.courseName || "", where: cfg.courseWhere || "", teeName: cfg.teeName || null, category: cfg.teeCategory || null,
        ...(cfg.teeName ? { picks: [{ tee: cfg.teeName, category: cfg.teeCategory || null }], played: holes.map((h: any) => ({ num: Number(h.num), nine: h.nine || null })) } : {}) }) })
      .then(async (res: Response) => (res.ok ? res.json() : null)) : null;
  } catch { r = null; }
  if (!compcheckShapeOk(r)) return { error: "course-check-unavailable", status: 503, message: "The course database couldn't be checked just now, so the event wasn't created. Try again in a moment." };
  if (r.sandbox === true) return { ...SANDBOX_REFUSAL }; // the catalog resolved the test course: refused for every production caller
  if (r.ambiguous) return { error: "course-ambiguous", message: "More than one course in the database has this name. Pick the course from the course search so the right one is used." };
  if (!r.found) {
    if (r.idUnknown) return { error: "course-id-unknown", message: "This event points at a course that isn't in the course database. Pick the course again from the course search." };
    if (custom) { cfg.courseSource = "custom"; return null; }
    return { error: "course-not-in-catalog", message: "This course isn't in the GS2 course database. Pick it from the course search, or confirm you are using your own scorecard." };
  }
  if (r.needsReview && !custom) return { error: "course-needs-review", issues: r.issues, message: "This course's scorecard is waiting for a course-data review, so it can't be used for an event yet. Everyday rounds can still use it." };
  if (r.fromMap && (!custom || noYards)) return FROM_MAP;
  if (custom) { cfg.courseSource = "custom"; return null; } // explicit, recorded custom card (structure validated above)
  // Compare with the SERVER's tee card.
  const ref: any[] | null = r.teeHoles;
  if (cfg.teeName && !ref) return { error: "tee-unknown", message: `The ${cfg.teeName} tee isn't on this course's scorecard. Pick one of its tees.` };
  // Tee categories: the category must be one this tee's card prints. Never scored on another category's row.
  if (cfg.teeCategory && (r.categoryUnknown || !cfg.teeName)) return { error: "tee-category-unknown", message: `The ${cfg.teeName || "course"} card has no separate row for that category. Pick the tee again.` };
  const card: any[] = ref || r.cardHoles || [];
  const key = (h: any) => `${h.nine || ""}#${Number(h.num)}`;
  const byKey = new Map(card.map((h: any) => [key(h), h]));
  const bad = holes.filter((h: any) => { const t: any = byKey.get(key(h)); return !t || (Number(t.par) || 0) !== (Number(h.par) || 0) || (netPossible && (Number(t.si) || 0) !== (Number(h.si) || 0)); });
  if (bad.length) return { error: "tee-card-mismatch", issues: bad.map((h: any) => ({ code: "hole", hole: h.num })), message: `The scorecard doesn't match the ${cfg.teeName || "course"} card on hole${bad.length > 1 ? "s" : ""} ${bad.map((h: any) => h.num).join(", ")}. Pick the tee again so its own card is used.` };
  cfg.courseId = r.id; cfg.courseRev = r.version; cfg.courseSource = "catalog";
  // The authoritative card for this tee and category (par, stroke index, yardage, rating, slope), for the caller's
  // snapshot: rating and slope are the SERVER's values for the category, never the client's.
  const tc = Array.isArray(r.picked) ? r.picked[0] : null;
  if (tc && Array.isArray(tc.holes) && tc.holes.length === holes.length) {
    // A category's rating and slope decide course handicaps: with a category chosen, the event's values must be the
    // catalog's own for that tee and category (both unknown is fine; a borrowed or stale value is refused).
    if (cfg.teeCategory && ("rating" in cfg || "slope" in cfg) && ((cfg.rating ?? null) !== (tc.rating ?? null) || (cfg.slope ?? null) !== (tc.slope ?? null)))
      return { error: "tee-card-mismatch", message: `The rating and slope don't match the ${cfg.teeName} tee's card for that category. Pick the tee again so its own card is used.` };
    cfg.teeCard = tc;
  }
  return null;
}

/** Strict shape of the catalog's /compcheck answer; anything else is treated as an outage (fail closed). */
export function compcheckShapeOk(r: any): boolean {
  if (!r || typeof r !== "object" || typeof r.found !== "boolean") return false;
  if (!r.found) return (r.ambiguous === undefined || typeof r.ambiguous === "boolean") && (r.idUnknown === undefined || typeof r.idUnknown === "boolean");
  const holesOk = (a: any) => Array.isArray(a) && a.every((h: any) => h && typeof h === "object" && Number.isFinite(Number(h.num)));
  return typeof r.id === "string" && r.id.length > 0 && typeof r.needsReview === "boolean" && holesOk(r.cardHoles) && (r.teeHoles === null || r.teeHoles === undefined || holesOk(r.teeHoles));
}
