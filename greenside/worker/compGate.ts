/// <reference types="@cloudflare/workers-types" />
// P11 (review 3) — ONE authoritative course check for every competition path (public outings, org outings, club and
// private tournaments at creation AND at start, league starts, Ryder Cup courses). Fails CLOSED.
//
// 1. Structure: par on every hole; a stroke-index permutation whenever handicap strokes can apply.
// 2. The catalog record (by catalog id, else name + town) is the AUTHORITY, never the client's copy:
//    - a record flagged for course-data review refuses ANY card for it (an edited row no longer escapes the flag);
//    - the named tee must exist on the record, and every submitted hole must be one of that tee's holes with the same
//      par (and SI when net is possible). A missing tee or hole is refused, not skipped.
// 3. A card with no catalog record is a CUSTOM scorecard: allowed only through the explicit custom path
//    (customCard: { reason }) and full structural validation. Silent fallbacks are gone.
// 4. If the catalog cannot be reached or answers nonsense, the event is refused ("course-check-unavailable").
// A casual round is never gated (honest raw scoring stays available). Sandbox ("test" env) events are judged on
// structure only: they never read or write the shared catalog.
import { competitionIssues } from "./cardValidate.ts";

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
  const issues = competitionIssues({ holes: holes.map((h: any) => ({ num: Number(h.num), nine: h.nine, par: Number(h.par) || null, si: Number(h.si) || null })) }).filter((i) => netPossible || !i.code.startsWith("si-"));
  if (issues.length) return { error: "course-incomplete", issues, message: issues.some((i) => i.code === "par-missing") ? "The scorecard is missing a par, so this event can't be scored fairly. Add it in the course setup." : "The scorecard's stroke index is missing or repeats a hole, so handicap strokes can't be given. Fix it in the course setup, or make the event gross only." };
  // The snapshot must be the named tee's own card in the event's own tee list too (unknown tee / missing hole refused).
  if (cfg.teeName && Array.isArray(cfg.tees) && cfg.tees.length) {
    const tee = cfg.tees.find((t: any) => t && t.name === cfg.teeName);
    const th: any[] = tee && Array.isArray(tee.holes) ? tee.holes : [];
    if (!th.length) return { error: "tee-unknown", message: `The ${cfg.teeName} tee isn't on this scorecard. Pick one of its tees.` };
    const mism = holes.some((h: any) => { const t = th.find((x: any) => Number(x.num) === Number(h.num) && String(x.nine || "") === String(h.nine || "")); return !t || (Number(t.par) || 0) !== (Number(h.par) || 0) || (netPossible && (Number(t.si) || 0) !== (Number(h.si) || 0)); });
    if (mism) return { error: "tee-card-mismatch", message: `The scorecard doesn't match the ${cfg.teeName} tee's par and stroke index. Pick the tee again so its own card is used.` };
  }
  const isTest = String(cfg.env || "").toLowerCase() === "test";
  if (isTest || !cfg.courseName) {
    // Without a name there is nothing to look up: the card itself is the event's custom card (validated above).
    return null;
  }
  const cat = env?.COURSE_CATALOG;
  let r: any = null;
  try {
    r = cat ? await (await cat.get(cat.idFromName("global")).fetch("https://do/compcheck", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ courseId: cfg.courseId || null, name: cfg.courseName, where: cfg.courseWhere || "", teeName: cfg.teeName || null }) })).json() : null;
  } catch { r = null; }
  if (!r || typeof r.found !== "boolean") return { error: "course-check-unavailable", status: 503, message: "The course database couldn't be checked just now, so the event wasn't created. Try again in a moment." };
  const custom = cfg.customCard && typeof cfg.customCard === "object" && String(cfg.customCard.reason || "").trim().length >= 3;
  if (!r.found) return null; // not a catalog course: its own card, validated above, is the custom card
  if (r.needsReview && !custom) return { error: "course-needs-review", issues: r.issues, message: "This course's scorecard is waiting for a course-data review, so it can't be used for an event yet. Everyday rounds can still use it." };
  if (custom) { cfg.courseSource = "custom"; return null; } // explicit, recorded custom card (structure validated above)
  // Compare with the SERVER's tee card.
  const ref: any[] | null = r.teeHoles;
  if (cfg.teeName && !ref) return { error: "tee-unknown", message: `The ${cfg.teeName} tee isn't on this course's scorecard. Pick one of its tees.` };
  const card: any[] = ref || r.cardHoles || [];
  const key = (h: any) => `${h.nine || ""}#${Number(h.num)}`;
  const byKey = new Map(card.map((h: any) => [key(h), h]));
  const bad = holes.filter((h: any) => { const t: any = byKey.get(key(h)); return !t || (Number(t.par) || 0) !== (Number(h.par) || 0) || (netPossible && (Number(t.si) || 0) !== (Number(h.si) || 0)); });
  if (bad.length) return { error: "tee-card-mismatch", issues: bad.map((h: any) => ({ code: "hole", hole: h.num })), message: `The scorecard doesn't match the ${cfg.teeName || "course"} card on hole${bad.length > 1 ? "s" : ""} ${bad.map((h: any) => h.num).join(", ")}. Pick the tee again so its own card is used.` };
  cfg.courseId = r.id; cfg.courseRev = r.version; cfg.courseSource = "catalog";
  return null;
}
